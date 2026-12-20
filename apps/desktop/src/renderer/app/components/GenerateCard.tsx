import { useEffect, useState } from 'react'
import { Cpu, FileJson, Sparkles, Square } from 'lucide-react'
import { PLACEHOLDERS, type ComfyCheck, type GenerationStatus, type LocalHardware, type PetDetail, type WorkflowInfo } from '@mypet/shared-types'
import { friendlyError, useApp } from '../state'
import { Badge, Button, Card, Field, SectionTitle, cx, inputClass } from '../ui'

const api = window.mypet

const RUNNING = new Set<GenerationStatus['state']>(['uploading', 'queued', 'running', 'downloading', 'importing'])

/**
 * Optional: make an animation from the pet's own photo with ComfyUI that the user installed and
 * runs on this computer. MyPet ships no AI model and downloads nothing for this.
 */
export function GenerateCard({ pet }: { pet: PetDetail }) {
  const { settings, updateSettings, guard } = useApp()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState(settings?.generation.comfyUrl ?? '')
  const [check, setCheck] = useState<ComfyCheck | null>(null)
  const [checking, setChecking] = useState(false)
  const [hardware, setHardware] = useState<LocalHardware | null>(null)
  const [workflow, setWorkflow] = useState<WorkflowInfo | null>(null)
  const [status, setStatus] = useState<GenerationStatus | null>(null)
  const poses = pet.poses.filter((p) => p.status === 'ready')
  const [poseId, setPoseId] = useState(poses.find((p) => p.isMain)?.id ?? poses[0]?.id ?? '')
  const [name, setName] = useState('AI animation')
  const [prompt, setPrompt] = useState('')
  const [fps, setFps] = useState(8)
  const [removeBackground, setRemoveBackground] = useState(true)

  useEffect(() => setUrl(settings?.generation.comfyUrl ?? ''), [settings?.generation.comfyUrl])
  useEffect(() => {
    if (!open) return
    void guard(async () => {
      setWorkflow(await api.generationWorkflow())
      setStatus(await api.generationStatus())
      setHardware(await api.localHardware())
    })
    return api.onGenerationChanged(setStatus)
  }, [open, guard])

  const runCheck = async (): Promise<void> => {
    setChecking(true)
    try {
      setCheck(await api.checkComfy())
    } catch (err) {
      setCheck({ reachable: false, message: friendlyError(err), devices: [], cpuOnly: false, comfyVersion: null })
    } finally {
      setChecking(false)
    }
  }

  const mine = status && status.petId === pet.id
  const running = !!status && RUNNING.has(status.state)

  return (
    <Card className="mb-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle hint="Optional and experimental. Uses ComfyUI that you install and run on this computer, with AI models you choose. MyPet includes no AI model and downloads nothing for this.">
          Make an animation with AI
        </SectionTitle>
        <Button onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Sparkles size={16} aria-hidden="true" />
          {open ? 'Hide' : 'Set up…'}
        </Button>
      </div>
      {open && (
        <div className="space-y-5">
          <p className="rounded-xl bg-warn-soft p-3 text-sm">
            AI results may not look exactly like your pet. A new animation always starts from your pet’s own photo, is marked “AI-generated”, and is only used if you
            approve it. Real videos of your pet give the most faithful movement.
          </p>

          <section aria-label="ComfyUI">
            <h3 className="mb-2 text-sm font-semibold">1. ComfyUI on this computer</h3>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-64 flex-1">
                <Field label="ComfyUI address" htmlFor="comfy-url" hint="Only addresses on this computer are allowed.">
                  <input
                    id="comfy-url"
                    className={inputClass}
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onBlur={() => url !== settings?.generation.comfyUrl && void updateSettings({ generation: { comfyUrl: url.trim() } })}
                  />
                </Field>
              </div>
              <Button onClick={() => void runCheck()} disabled={checking}>
                {checking ? 'Checking…' : 'Check ComfyUI'}
              </Button>
            </div>
            {check && (
              <div role="status" data-testid="comfy-check" className={cx('mt-2 text-sm', check.reachable ? (check.cpuOnly ? 'text-warn' : 'text-ok') : 'text-warn')}>
                {check.message}
                {check.devices.length > 0 && (
                  <ul className="mt-1 text-muted">
                    {check.devices.map((d) => (
                      <li key={d.name}>
                        ComfyUI uses: {d.name}
                        {d.vramGB !== null ? ` (${d.vramGB} GB video memory)` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {hardware && (
              <p className="mt-2 flex items-start gap-2 text-xs text-muted">
                <Cpu size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                This computer: {hardware.cpu} ({hardware.cores} threads), {hardware.ramGB} GB memory
                {hardware.gpus.length ? `, ${hardware.gpus.join(', ')}` : ''}. Video models usually need a graphics card with 8 GB or more.
              </p>
            )}
          </section>

          <section aria-label="Workflow">
            <h3 className="mb-2 text-sm font-semibold">2. Workflow</h3>
            {workflow ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Badge>
                  <FileJson size={14} aria-hidden="true" /> {workflow.name}
                </Badge>
                <span className="text-muted">
                  {workflow.nodeCount} nodes{workflow.usesPrompt ? ', uses your description' : ''}
                </span>
                <Button variant="ghost" onClick={() => void guard(async () => (await api.removeWorkflow(), setWorkflow(null)))}>
                  Remove
                </Button>
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <p className="text-muted">
                  In ComfyUI, build an image-to-animation workflow whose “Load Image” node uses <code>{PLACEHOLDERS.image}</code> as the image, and that saves PNG frames
                  (or one animated WebP or GIF). Optionally use <code>{PLACEHOLDERS.prompt}</code> in a text and <code>{PLACEHOLDERS.seed}</code> as a seed. Then use
                  “Export (API)” and choose that file here.
                </p>
                <Button onClick={() => void guard(async () => setWorkflow((await api.chooseWorkflow()) ?? workflow))}>
                  <FileJson size={16} aria-hidden="true" />
                  Choose workflow…
                </Button>
              </div>
            )}
          </section>

          <section aria-label="Make it">
            <h3 className="mb-2 text-sm font-semibold">3. Make it</h3>
            {poses.length === 0 ? (
              <p className="text-sm text-muted">Add a photo of your pet first.</p>
            ) : (
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void guard(async () => setStatus(await api.startGeneration({ petId: pet.id, poseId, name: name.trim(), prompt: prompt.trim(), fps, removeBackground })))
                }}
              >
                <Field label="Photo to start from" htmlFor="gen-pose">
                  <select id="gen-pose" className={inputClass} value={poseId} onChange={(e) => setPoseId(e.target.value)}>
                    {poses.map((p, i) => (
                      <option key={p.id} value={p.id}>
                        {p.isMain ? 'Main photo' : `Photo ${i + 1}`}
                        {p.label ? ` (${p.label})` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Name" htmlFor="gen-name">
                  <input id="gen-name" className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
                </Field>
                {workflow?.usesPrompt && (
                  <div className="sm:col-span-2">
                    <Field label="What should your pet do?" htmlFor="gen-prompt" hint="Sent only to ComfyUI on this computer.">
                      <input id="gen-prompt" className={inputClass} value={prompt} maxLength={500} placeholder="walking slowly to the right" onChange={(e) => setPrompt(e.target.value)} />
                    </Field>
                  </div>
                )}
                <Field label="Frames per second" htmlFor="gen-fps">
                  <input id="gen-fps" type="number" min={1} max={30} className={inputClass} value={fps} onChange={(e) => setFps(Math.max(1, Math.min(30, Number(e.target.value) || 8)))} />
                </Field>
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={removeBackground} onChange={(e) => setRemoveBackground(e.target.checked)} />
                  Remove the background from each frame
                </label>
                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                  <Button type="submit" variant="primary" disabled={!workflow || running || !name.trim()}>
                    <Sparkles size={16} aria-hidden="true" />
                    Make animation
                  </Button>
                  <span className="text-xs text-muted">Your pet’s photo is sent to ComfyUI at {settings?.generation.comfyUrl}, on this computer only.</span>
                </div>
              </form>
            )}
            {status && status.state !== 'idle' && (mine || running) && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p role="status" data-testid="generation-status" className={cx('text-sm', status.state === 'failed' ? 'text-warn' : status.state === 'done' ? 'text-ok' : '')}>
                  {status.message}
                </p>
                {running && (
                  <Button onClick={() => void guard(() => api.cancelGeneration())}>
                    <Square size={16} aria-hidden="true" />
                    Stop
                  </Button>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </Card>
  )
}
