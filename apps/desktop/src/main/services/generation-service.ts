import { randomInt, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ComfyWorkflowSchema,
  GENERATION_TIMEOUT_MS,
  MAX_GENERATED_FILES,
  MAX_WORKFLOW_BYTES,
  PLACEHOLDERS,
  type ComfyCheck,
  type ComfyWorkflow,
  type GenerationRequest,
  type GenerationStatus,
  type WorkflowInfo,
} from '@mypet/shared-types'

export type FetchFn = typeof fetch

const REQUEST_TIMEOUT_MS = 30_000
const MAX_OUTPUT_BYTES = 50 * 1024 * 1024
const OUTPUT_EXTS = new Set(['png', 'webp', 'jpg', 'jpeg', 'gif'])

/** A failure whose message is safe and useful to show. */
export class GenerationError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// ---- ComfyUI's HTTP API (on this computer only) -------------------------------------------------

export interface ComfyOutputFile {
  filename: string
  subfolder: string
  type: string
}

export class ComfyClient {
  constructor(
    private readonly baseURL: () => string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private url(p: string): string {
    return `${this.baseURL().replace(/\/+$/, '')}${p}`
  }

  private async request(p: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    try {
      return await this.fetchFn(this.url(p), { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    } catch (err) {
      if (signal?.aborted) throw new GenerationError('Stopped.')
      throw new GenerationError(
        err instanceof Error && err.name === 'TimeoutError' ? 'ComfyUI took too long to answer.' : 'Couldn’t reach ComfyUI. Is it running on this computer?',
      )
    }
  }

  private async json(p: string, init: RequestInit = {}, signal?: AbortSignal): Promise<unknown> {
    const res = await this.request(p, init, signal)
    const body = (await res.json().catch(() => null)) as unknown
    if (!res.ok) {
      const err = isObj(body) && isObj(body.error) && typeof body.error.message === 'string' ? body.error.message : `HTTP ${res.status}`
      const details =
        isObj(body) && isObj(body.node_errors)
          ? Object.values(body.node_errors)
              .flatMap((n) => (isObj(n) && Array.isArray(n.errors) ? n.errors : []))
              .flatMap((e) => (isObj(e) && typeof e.message === 'string' ? [String(e.details || e.message)] : []))
          : []
      throw new GenerationError(`ComfyUI couldn’t run the workflow: ${[err, ...details].join('; ').slice(0, 300)}`)
    }
    return body
  }

  async check(): Promise<ComfyCheck> {
    try {
      const body = await this.json('/system_stats')
      const devices = (isObj(body) && Array.isArray(body.devices) ? body.devices : []).filter(isObj).map((d) => ({
        name: typeof d.name === 'string' ? d.name : 'Unknown device',
        type: typeof d.type === 'string' ? d.type : 'unknown',
        vramGB: typeof d.vram_total === 'number' && d.vram_total > 0 ? Math.round((d.vram_total / 1024 ** 3) * 10) / 10 : null,
      }))
      const system = isObj(body) && isObj(body.system) ? body.system : {}
      const cpuOnly = devices.length === 0 || devices.every((d) => d.type === 'cpu')
      return {
        reachable: true,
        message: cpuOnly
          ? 'Connected to ComfyUI. It runs on the processor only, so making an animation can take a very long time.'
          : 'Connected to ComfyUI.',
        devices,
        cpuOnly,
        comfyVersion: typeof system.comfyui_version === 'string' ? system.comfyui_version : null,
      }
    } catch (err) {
      return { reachable: false, message: err instanceof GenerationError ? err.message : 'Couldn’t reach ComfyUI.', devices: [], cpuOnly: false, comfyVersion: null }
    }
  }

  async upload(png: Buffer, name: string, signal: AbortSignal): Promise<string> {
    const form = new FormData()
    form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), name)
    form.append('type', 'input')
    form.append('overwrite', 'true')
    const body = await this.json('/upload/image', { method: 'POST', body: form }, signal)
    if (!isObj(body) || typeof body.name !== 'string') throw new GenerationError('ComfyUI didn’t accept the photo.')
    return typeof body.subfolder === 'string' && body.subfolder ? `${body.subfolder}/${body.name}` : body.name
  }

  async queue(workflow: ComfyWorkflow, clientId: string, signal: AbortSignal): Promise<string> {
    const body = await this.json('/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow, client_id: clientId }) }, signal)
    if (!isObj(body) || typeof body.prompt_id !== 'string') throw new GenerationError('ComfyUI didn’t start the workflow.')
    return body.prompt_id
  }

  /** null while it's still waiting or running. */
  async result(promptId: string, signal: AbortSignal): Promise<{ ok: boolean; files: ComfyOutputFile[]; error: string | null } | null> {
    const body = await this.json(`/history/${encodeURIComponent(promptId)}`, {}, signal)
    const entry = isObj(body) ? body[promptId] : undefined
    if (!isObj(entry)) return null
    const status = isObj(entry.status) ? entry.status : {}
    if (status.status_str === 'error') {
      const msg = Array.isArray(status.messages)
        ? status.messages
            .filter((m): m is [string, Record<string, unknown>] => Array.isArray(m) && m[0] === 'execution_error' && isObj(m[1]))
            .map((m) => String(m[1].exception_message ?? ''))
            .find(Boolean)
        : undefined
      return { ok: false, files: [], error: msg ? msg.slice(0, 300) : 'The workflow stopped with an error.' }
    }
    if (status.completed === false) return null
    const outputs = isObj(entry.outputs) ? entry.outputs : {}
    const files: ComfyOutputFile[] = []
    for (const nodeId of Object.keys(outputs).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))) {
      const out = outputs[nodeId]
      if (!isObj(out)) continue
      for (const key of ['images', 'gifs']) {
        const list = out[key]
        if (!Array.isArray(list)) continue
        for (const f of list) {
          if (isObj(f) && typeof f.filename === 'string' && f.type === 'output') files.push({ filename: f.filename, subfolder: typeof f.subfolder === 'string' ? f.subfolder : '', type: 'output' })
        }
      }
    }
    return { ok: true, files, error: null }
  }

  async download(f: ComfyOutputFile, signal: AbortSignal): Promise<Buffer> {
    const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder, type: f.type })
    const res = await this.request(`/view?${q}`, {}, signal)
    if (!res.ok) throw new GenerationError(`ComfyUI couldn’t send "${f.filename}".`)
    const declared = Number(res.headers.get('content-length') ?? 0)
    if (declared > MAX_OUTPUT_BYTES) throw new GenerationError(`"${f.filename}" is too large.`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.byteLength > MAX_OUTPUT_BYTES) throw new GenerationError(`"${f.filename}" is too large.`)
    return buf
  }

  async stop(promptId: string): Promise<void> {
    // Remove it from the queue if it hasn't started, and interrupt it if it's running.
    await this.request('/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ delete: [promptId] }) }).catch(() => {})
    await this.request('/interrupt', { method: 'POST' }).catch(() => {})
  }
}

// ---- workflows ---------------------------------------------------------------------------------

/** Check a workflow file and describe it. It must start from the pet's own photo. */
export function parseWorkflow(text: string): { workflow: ComfyWorkflow; usesPrompt: boolean; usesSeed: boolean } {
  if (Buffer.byteLength(text) > MAX_WORKFLOW_BYTES) throw new GenerationError('That workflow file is too large.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new GenerationError('That file isn’t a workflow (it isn’t JSON).')
  }
  if (isObj(raw) && Array.isArray(raw.nodes)) {
    throw new GenerationError('This is a ComfyUI workflow in the editor format. In ComfyUI, use "Export (API)" and choose that file.')
  }
  const parsed = ComfyWorkflowSchema.safeParse(raw)
  if (!parsed.success) throw new GenerationError('That file isn’t a ComfyUI workflow in API format.')
  const strings = collectStrings(parsed.data)
  if (!strings.some((s) => s === PLACEHOLDERS.image)) {
    throw new GenerationError(`The workflow must load your pet’s photo: set the image of a "Load Image" node to ${PLACEHOLDERS.image}.`)
  }
  return { workflow: parsed.data, usesPrompt: strings.some((s) => s.includes(PLACEHOLDERS.prompt)), usesSeed: strings.some((s) => s === PLACEHOLDERS.seed) }
}

function collectStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v)
  else if (Array.isArray(v)) for (const x of v) collectStrings(x, out)
  else if (isObj(v)) for (const x of Object.values(v)) collectStrings(x, out)
  return out
}

/** The workflow with the pet's photo, the prompt and a seed put in place of the placeholders. */
export function fillWorkflow(workflow: ComfyWorkflow, values: { image: string; prompt: string; seed: number }): ComfyWorkflow {
  const fill = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (v === PLACEHOLDERS.image) return values.image
      if (v === PLACEHOLDERS.seed) return values.seed
      return v.split(PLACEHOLDERS.prompt).join(values.prompt)
    }
    if (Array.isArray(v)) return v.map(fill)
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
    return v
  }
  return fill(workflow) as ComfyWorkflow
}

// ---- the service -------------------------------------------------------------------------------

export interface GenerationDeps {
  dir: string
  comfy: ComfyClient
  /** The pet's ready cut-out of this pose, or null. */
  poseCutout: (petId: string, poseId: string) => string | null
  tempDir: (petId: string) => string
  importResult: (petId: string, result: { dir: string; files: string[] }, opts: { name: string; fps: number; removeBackground: boolean; originName: string }) => Promise<string>
  changed: (s: GenerationStatus) => void
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

const IDLE: GenerationStatus = { state: 'idle', petId: null, message: '', animationId: null, startedAt: null }

/**
 * Runs a ComfyUI workflow the user chose on their pet's own photo, one run at a time, and imports
 * what it makes as an AI-generated animation that waits for the user's approval.
 */
export class GenerationService {
  private current: GenerationStatus = IDLE
  private abort: AbortController | null = null
  private promptId: string | null = null
  private readonly sleep: (ms: number) => Promise<void>
  private readonly now: () => number

  constructor(private readonly d: GenerationDeps) {
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.now = d.now ?? Date.now
  }

  private get file(): string {
    return join(this.d.dir, 'workflow.json')
  }

  status(): GenerationStatus {
    return this.current
  }

  private set(patch: Partial<GenerationStatus>): void {
    this.current = { ...this.current, ...patch }
    this.d.changed(this.current)
  }

  get busy(): boolean {
    return this.abort !== null
  }

  async workflow(): Promise<{ info: WorkflowInfo; workflow: ComfyWorkflow } | null> {
    if (!existsSync(this.file)) return null
    try {
      const stored = JSON.parse(await readFile(this.file, 'utf8')) as { info: WorkflowInfo; workflow: unknown }
      const parsed = ComfyWorkflowSchema.safeParse(stored.workflow)
      return parsed.success ? { info: stored.info, workflow: parsed.data } : null
    } catch {
      return null
    }
  }

  async saveWorkflow(name: string, text: string): Promise<WorkflowInfo> {
    const { workflow, usesPrompt, usesSeed } = parseWorkflow(text)
    const info: WorkflowInfo = { name: name.slice(0, 200), nodeCount: Object.keys(workflow).length, usesPrompt, usesSeed, importedAt: new Date(this.now()).toISOString() }
    await mkdir(this.d.dir, { recursive: true })
    await writeFile(this.file, JSON.stringify({ info, workflow }))
    return info
  }

  async removeWorkflow(): Promise<void> {
    await rm(this.file, { force: true })
  }

  /** Starts a run in the background; progress arrives through `changed`. */
  async start(req: GenerationRequest): Promise<GenerationStatus> {
    if (this.busy) throw new GenerationError('An animation is already being made. Wait for it or stop it first.')
    const stored = await this.workflow()
    if (!stored) throw new GenerationError('Choose a ComfyUI workflow first.')
    const cutout = this.d.poseCutout(req.petId, req.poseId)
    if (!cutout) throw new GenerationError('Choose a finished photo of your pet.')
    const abort = new AbortController()
    this.abort = abort
    this.promptId = null
    this.current = { state: 'uploading', petId: req.petId, message: 'Sending your pet’s photo to ComfyUI on this computer…', animationId: null, startedAt: new Date(this.now()).toISOString() }
    this.d.changed(this.current)
    void this.run(req, stored.workflow, cutout, abort.signal)
      .catch((err: unknown) => {
        if (abort.signal.aborted) this.set({ state: 'cancelled', message: 'Stopped. Nothing was added.' })
        else this.set({ state: 'failed', message: err instanceof GenerationError ? err.message : 'Making the animation failed.' })
      })
      .finally(() => {
        this.abort = null
        this.promptId = null
      })
    return this.current
  }

  private async run(req: GenerationRequest, workflow: ComfyWorkflow, cutout: string, signal: AbortSignal): Promise<void> {
    const c = this.d.comfy
    const image = await c.upload(await readFile(cutout), `mypet_${randomUUID()}.png`, signal)
    const filled = fillWorkflow(workflow, { image, prompt: req.prompt, seed: randomInt(0, 2 ** 31) })
    this.set({ state: 'queued', message: 'Waiting for ComfyUI…' })
    this.promptId = await c.queue(filled, randomUUID(), signal)
    const started = this.now()
    let result: Awaited<ReturnType<ComfyClient['result']>> = null
    while (!result) {
      if (signal.aborted) throw new GenerationError('Stopped.')
      if (this.now() - started > GENERATION_TIMEOUT_MS) throw new GenerationError('ComfyUI didn’t finish within an hour, so MyPet stopped waiting.')
      await this.sleep(2000)
      result = await c.result(this.promptId, signal)
      if (!result && this.current.state !== 'running') this.set({ state: 'running', message: 'ComfyUI is making the animation. This can take several minutes.' })
    }
    if (!result.ok) throw new GenerationError(`ComfyUI stopped with an error: ${result.error}`)
    const files = result.files.filter((f) => OUTPUT_EXTS.has(f.filename.split('.').pop()?.toLowerCase() ?? ''))
    if (!files.length) {
      throw new GenerationError(
        result.files.length
          ? 'The workflow saved files MyPet can’t import. Save the frames as PNG images (Save Image node) or one animated WebP or GIF.'
          : 'The workflow finished without saving any images. Add a "Save Image" node.',
      )
    }
    if (files.length > MAX_GENERATED_FILES) throw new GenerationError(`The workflow made ${files.length} images; at most ${MAX_GENERATED_FILES} can be imported.`)

    this.set({ state: 'downloading', message: `Collecting ${files.length} image${files.length === 1 ? '' : 's'} from ComfyUI…` })
    const dir = this.d.tempDir(req.petId)
    await mkdir(dir, { recursive: true })
    const paths: string[] = []
    try {
      for (const [i, f] of files.entries()) {
        const ext = (f.filename.split('.').pop() ?? 'png').toLowerCase()
        const p = join(dir, `frame_${String(i).padStart(4, '0')}.${ext}`)
        await writeFile(p, await c.download(f, signal))
        paths.push(p)
      }
    } catch (err) {
      await rm(dir, { recursive: true, force: true })
      throw err
    }
    if (signal.aborted) {
      await rm(dir, { recursive: true, force: true })
      throw new GenerationError('Stopped.')
    }
    this.set({ state: 'importing', message: 'Adding it to your pet’s animations…' })
    const animationId = await this.d.importResult(req.petId, { dir, files: paths }, { name: req.name, fps: req.fps, removeBackground: req.removeBackground, originName: 'Made with ComfyUI from your pet’s photo' })
    this.set({ state: 'done', message: 'Done. Check the new animation below and approve it if it looks like your pet.', animationId })
  }

  async cancel(): Promise<void> {
    if (!this.abort) return
    this.abort.abort()
    if (this.promptId) await this.d.comfy.stop(this.promptId)
  }

  petRemoved(petId: string): void {
    if (this.current.petId === petId) void this.cancel()
  }
}
