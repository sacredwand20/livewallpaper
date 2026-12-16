import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GenerationStatus } from '@mypet/shared-types'
import { ComfyClient, fillWorkflow, GenerationService, parseWorkflow } from './generation-service'

const PET = '11111111-1111-4111-8111-111111111111'
const POSE = '22222222-2222-4222-8222-222222222222'
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

const WORKFLOW = {
  '1': { class_type: 'LoadImage', inputs: { image: '{{PET_IMAGE}}' } },
  '2': { class_type: 'CLIPTextEncode', inputs: { text: 'a cat, {{PROMPT}}, same fur' } },
  '3': { class_type: 'KSampler', inputs: { seed: '{{SEED}}', model: ['4', 0] } },
  '9': { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
}

// ---- a stand-in ComfyUI ------------------------------------------------------------------------

interface Fake {
  url: string
  uploads: { body: string }[]
  prompts: Record<string, unknown>[]
  stops: string[]
  /** How many history polls before it's finished. */
  pollsLeft: number
  outcome: 'ok' | 'error' | 'video'
}

let server: Server
let fake: Fake

async function startFake(): Promise<Fake> {
  const f: Fake = { url: '', uploads: [], prompts: [], stops: [], pollsLeft: 1, outcome: 'ok' }
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      const json = (v: unknown, status = 200): void => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(v))
      }
      const url = new URL(req.url ?? '/', 'http://x')
      if (url.pathname === '/system_stats') return json({ system: { comfyui_version: '0.9.9' }, devices: [{ name: 'cuda:0 Test GPU', type: 'cuda', vram_total: 12 * 1024 ** 3 }] })
      if (url.pathname === '/upload/image') {
        f.uploads.push({ body: body.toString('latin1') })
        return json({ name: 'mypet_upload.png', subfolder: '', type: 'input' })
      }
      if (url.pathname === '/prompt') {
        const p = JSON.parse(body.toString()) as { prompt: Record<string, unknown> }
        f.prompts.push(p.prompt)
        return json({ prompt_id: 'p1', number: 1, node_errors: {} })
      }
      if (url.pathname === '/history/p1') {
        if (f.pollsLeft-- > 0) return json({})
        if (f.outcome === 'error') return json({ p1: { status: { status_str: 'error', completed: false, messages: [['execution_error', { exception_message: 'CUDA out of memory' }]] }, outputs: {} } })
        const images =
          f.outcome === 'video'
            ? [{ filename: 'clip.mp4', subfolder: '', type: 'output' }]
            : [0, 1, 2].map((i) => ({ filename: `pet_${i}.png`, subfolder: 'mypet', type: 'output' })).concat([{ filename: 'preview.png', subfolder: '', type: 'temp' }])
        return json({ p1: { status: { status_str: 'success', completed: true }, outputs: { '9': { images } } } })
      }
      if (url.pathname === '/view') {
        res.writeHead(200, { 'content-type': 'image/png' })
        return res.end(Buffer.concat([PNG, Buffer.from(url.searchParams.get('filename') ?? '')]))
      }
      if (url.pathname === '/queue' || url.pathname === '/interrupt') {
        f.stops.push(url.pathname)
        return json({})
      }
      json({ error: { message: 'not found' } }, 404)
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return f
}

let dir: string
let statuses: GenerationStatus[]
let imported: { petId: string; files: string[]; contents: string[]; opts: { name: string; fps: number; removeBackground: boolean } }[]
let svc: GenerationService

beforeEach(async () => {
  fake = await startFake()
  dir = mkdtempSync(join(tmpdir(), 'mypet-gen-'))
  writeFileSync(join(dir, 'cutout.png'), PNG)
  statuses = []
  imported = []
  let n = 0
  svc = new GenerationService({
    dir: join(dir, 'generation'),
    comfy: new ComfyClient(() => fake.url),
    poseCutout: (petId, poseId) => (petId === PET && poseId === POSE ? join(dir, 'cutout.png') : null),
    tempDir: () => join(dir, 'tmp', String(n++)),
    importResult: async (petId, result, opts) => {
      imported.push({ petId, files: result.files, contents: result.files.map((f) => readFileSync(f, 'latin1')), opts })
      return 'anim-1'
    },
    changed: (s) => statuses.push(s),
    sleep: async () => {},
  })
})
afterEach(() => {
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

const settle = async (): Promise<GenerationStatus> => {
  for (let i = 0; i < 200 && svc.busy; i++) await new Promise((r) => setTimeout(r, 5))
  return svc.status()
}

const req = { petId: PET, poseId: POSE, name: 'AI walk', prompt: 'walking', fps: 8, removeBackground: true }

describe('workflows', () => {
  it('must load the pet’s own photo through {{PET_IMAGE}}, in API format', () => {
    expect(parseWorkflow(JSON.stringify(WORKFLOW))).toMatchObject({ usesPrompt: true, usesSeed: true })
    expect(() => parseWorkflow(JSON.stringify({ '1': { class_type: 'LoadImage', inputs: { image: 'someone_else.png' } } }))).toThrow('{{PET_IMAGE}}')
    expect(() => parseWorkflow(JSON.stringify({ nodes: [], links: [] }))).toThrow('Export (API)')
    expect(() => parseWorkflow('not json')).toThrow('isn’t JSON')
  })

  it('puts the uploaded photo, prompt and a number seed in place', () => {
    const w = fillWorkflow(WORKFLOW, { image: 'up.png', prompt: 'sleeping', seed: 42 })
    expect(w['1']!.inputs.image).toBe('up.png')
    expect(w['2']!.inputs.text).toBe('a cat, sleeping, same fur')
    expect(w['3']!.inputs.seed).toBe(42)
    expect(w['3']!.inputs.model).toEqual(['4', 0])
  })
})

describe('GenerationService with a stand-in ComfyUI', () => {
  it('reports the hardware ComfyUI runs on', async () => {
    const c = await new ComfyClient(() => fake.url).check()
    expect(c).toMatchObject({ reachable: true, cpuOnly: false, comfyVersion: '0.9.9', devices: [{ name: 'cuda:0 Test GPU', type: 'cuda', vramGB: 12 }] })
    const off = await new ComfyClient(() => 'http://127.0.0.1:1').check()
    expect(off.reachable).toBe(false)
    expect(off.message).toBe('Couldn’t reach ComfyUI. Is it running on this computer?')
  })

  it('needs a workflow and a finished photo of the pet', async () => {
    await expect(svc.start(req)).rejects.toThrow('Choose a ComfyUI workflow first.')
    await svc.saveWorkflow('wf.json', JSON.stringify(WORKFLOW))
    await expect(svc.start({ ...req, poseId: '33333333-3333-4333-8333-333333333333' })).rejects.toThrow('finished photo')
    expect(fake.uploads).toHaveLength(0)
  })

  it('uploads the pet’s cut-out, runs the workflow, collects only the output images and imports them for approval', async () => {
    const info = await svc.saveWorkflow('walk.json', JSON.stringify(WORKFLOW))
    expect(info).toMatchObject({ name: 'walk.json', nodeCount: 4, usesPrompt: true })
    expect((await svc.workflow())?.info.name).toBe('walk.json')

    await svc.start(req)
    const end = await settle()
    expect(end).toMatchObject({ state: 'done', animationId: 'anim-1', petId: PET })
    expect(statuses.map((s) => s.state)).toEqual(['uploading', 'queued', 'running', 'downloading', 'importing', 'done'])
    expect(fake.uploads[0]!.body).toContain('\x89PNG')
    const sent = fake.prompts[0] as typeof WORKFLOW
    expect(sent['1'].inputs.image).toBe('mypet_upload.png')
    expect(sent['2'].inputs.text).toBe('a cat, walking, same fur')
    expect(typeof sent['3'].inputs.seed).toBe('number')
    // Three output frames, in order; the temporary preview isn't taken.
    expect(imported[0]!.contents.map((c) => c.slice(PNG.length))).toEqual(['pet_0.png', 'pet_1.png', 'pet_2.png'])
    expect(imported[0]!.opts).toMatchObject({ name: 'AI walk', fps: 8, removeBackground: true })
  })

  it('reports ComfyUI’s own error, and files it can’t import', async () => {
    await svc.saveWorkflow('wf.json', JSON.stringify(WORKFLOW))
    fake.outcome = 'error'
    await svc.start(req)
    expect(await settle()).toMatchObject({ state: 'failed', message: 'ComfyUI stopped with an error: CUDA out of memory' })
    fake.outcome = 'video'
    fake.pollsLeft = 0
    await svc.start(req)
    expect((await settle()).message).toContain('Save the frames as PNG images')
    expect(imported).toHaveLength(0)
  })

  it('can be stopped: it asks ComfyUI to drop the run and adds nothing', async () => {
    await svc.saveWorkflow('wf.json', JSON.stringify(WORKFLOW))
    fake.pollsLeft = 1000
    await svc.start(req)
    await expect(svc.start(req)).rejects.toThrow('already being made')
    for (let i = 0; i < 100 && svc.status().state !== 'running'; i++) await new Promise((r) => setTimeout(r, 5))
    await svc.cancel()
    expect(await settle()).toMatchObject({ state: 'cancelled' })
    expect(fake.stops).toEqual(['/queue', '/interrupt'])
    expect(imported).toHaveLength(0)
  })
})
