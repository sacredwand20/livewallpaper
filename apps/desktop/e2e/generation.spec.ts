import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { PetDetail } from '@mypet/shared-types'
import { launch, shotDir } from './helpers'

/**
 * Optional AI animation generation against a STAND-IN ComfyUI on 127.0.0.1: it returns frames
 * made from the licensed sample cat (synthetic, see fixtures/make_media.py), not AI output. This
 * checks MyPet's side: hardware report, workflow checks, the pet's own photo being sent, the
 * frames coming back as an "AI-generated" animation that waits for approval, and stopping.
 * Real generation quality needs ComfyUI and a model on a real PC (TESTING W78–W81).
 */
const repo = resolve(__dirname, '..', '..', '..')
const modelPath = [process.env.MYPET_MODEL_PATH, join(repo, '.models', 'birefnet-general-lite.onnx'), join(homedir(), '.cache', 'mypet-models', 'birefnet-general-lite.onnx')].find(
  (p): p is string => !!p && existsSync(p),
)
const python = process.env.MYPET_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')
const cutout = join(repo, 'assets', 'builtin-pets', 'sample-chelsea', 'cutout.png')

let dataDir: string
let workDir: string
let app: ElectronApplication | null = null
let server: Server | null = null

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
  workDir = mkdtempSync(join(tmpdir(), 'mypet-media-'))
})
test.afterEach(async ({}, testInfo) => {
  await app?.close().catch(() => undefined)
  app = null
  server?.close()
  server = null
  const log = join(dataDir, 'logs', 'main.log')
  if (testInfo.status !== testInfo.expectedStatus && existsSync(log)) {
    await testInfo.attach('main.log', { body: readFileSync(log, 'utf8'), contentType: 'text/plain' })
  }
  rmSync(dataDir, { recursive: true, force: true })
  rmSync(workDir, { recursive: true, force: true })
})

const getPet = (page: Page, id: string): Promise<PetDetail> => page.evaluate((petId) => window.mypet.getPet(petId), id)

test('AI animation with ComfyUI (stand-in): pet’s own photo in, AI-generated animation out, waiting for approval', async () => {
  test.skip(!modelPath, 'The background removal model is not available on this machine.')
  test.setTimeout(400_000)

  // Frames the stand-in "generates": synthetic bobbing frames of the licensed sample cat.
  const framesDir = join(workDir, 'frames')
  execFileSync(python, [join(__dirname, 'fixtures', 'make_media.py'), 'frames', cutout, framesDir])
  const frames = readdirSync(framesDir).sort()
  const photo = join(workDir, 'synthetic-cat.jpg')
  execFileSync(python, [join(__dirname, 'fixtures', 'make_scene.py'), cutout, photo])

  const uploads: Buffer[] = []
  const prompts: Record<string, { inputs: Record<string, unknown> }>[] = []
  let hold = false
  const stops: string[] = []
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const json = (v: unknown): void => {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(v))
      }
      const url = new URL(req.url ?? '/', 'http://x')
      if (url.pathname === '/system_stats') return json({ system: { comfyui_version: 'stand-in' }, devices: [{ name: 'cuda:0 Stand-in GPU', type: 'cuda', vram_total: 8 * 1024 ** 3 }] })
      if (url.pathname === '/upload/image') return (uploads.push(Buffer.concat(chunks)), json({ name: 'mypet_in.png', subfolder: '', type: 'input' }))
      if (url.pathname === '/prompt') return (prompts.push(JSON.parse(Buffer.concat(chunks).toString()).prompt), json({ prompt_id: `p${prompts.length}` }))
      if (url.pathname.startsWith('/history/')) {
        const id = url.pathname.split('/')[2] as string
        if (hold) return json({})
        return json({ [id]: { status: { status_str: 'success', completed: true }, outputs: { '9': { images: frames.map((f) => ({ filename: f, subfolder: '', type: 'output' })) } } } })
      }
      if (url.pathname === '/view') {
        res.writeHead(200, { 'content-type': 'image/png' })
        return res.end(readFileSync(join(framesDir, url.searchParams.get('filename') as string)))
      }
      if (url.pathname === '/queue' || url.pathname === '/interrupt') return (stops.push(url.pathname), json({}))
      res.writeHead(404)
      res.end()
    })
  })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  const comfyUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  // Workflow files the user would export from ComfyUI.
  const editorFormat = join(workDir, 'editor.json')
  writeFileSync(editorFormat, JSON.stringify({ nodes: [], links: [] }))
  const workflowFile = join(workDir, 'pet-walk-api.json')
  writeFileSync(
    workflowFile,
    JSON.stringify({
      '1': { class_type: 'LoadImage', inputs: { image: '{{PET_IMAGE}}' } },
      '2': { class_type: 'CLIPTextEncode', inputs: { text: '{{PROMPT}}' } },
      '9': { class_type: 'SaveImage', inputs: { images: ['1', 0] } },
    }),
  )

  app = await launch(dataDir, { MYPET_MODEL_PATH: modelPath as string })
  const page = await app.firstWindow()
  await page.evaluate(() => window.mypet.updateSettings({ activity: { autonomous: false, sleepWhenAway: false } }))
  const petId = await page.evaluate(
    async () =>
      (
        await window.mypet.createPet({ name: 'Pepper', species: 'cat', breed: null, sex: null, birthday: null, ageNote: null, personality: 'playful', activityLevel: 3, restingSpot: 'taskbar', notes: null })
      ).id,
  )
  await page.evaluate(([id, p]) => window.mypet.addPhotos(id, [p]), [petId, photo] as const)
  await expect.poll(async () => (await getPet(page, petId)).poses[0]?.status, { timeout: 300_000 }).toBe('ready')

  await page.getByRole('navigation').getByRole('button', { name: 'Animation Studio' }).click()
  await page.getByRole('button', { name: /Pepper/ }).click()
  await page.getByRole('button', { name: 'Set up…' }).click()

  // ComfyUI: only this computer; the stand-in reports its graphics card; this computer's hardware is shown.
  const address = page.getByLabel('ComfyUI address')
  await address.fill('http://10.1.2.3:8188')
  await address.blur()
  await expect(page.getByRole('alert').filter({ hasText: 'Use an address on this computer' })).toHaveText('Use an address on this computer, like http://127.0.0.1:8188')
  await address.fill(comfyUrl)
  await address.blur()
  await page.getByRole('button', { name: 'Check ComfyUI' }).click()
  await expect(page.getByTestId('comfy-check')).toContainText('Connected to ComfyUI.')
  await expect(page.getByTestId('comfy-check')).toContainText('ComfyUI uses: cuda:0 Stand-in GPU (8 GB video memory)')
  await expect(page.getByText(/^This computer: .+ threads\), \d+ GB memory/)).toBeVisible()

  // Workflows: the editor format is refused with a hint; the API format is accepted.
  const choose = (file: string) =>
    app!.evaluate(({ dialog }, f) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as typeof dialog.showOpenDialog
    }, file)
  await expect(page.getByRole('button', { name: 'Make animation' })).toBeDisabled()
  await choose(editorFormat)
  await page.getByRole('button', { name: 'Choose workflow…' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Export (API)' })).toBeVisible()
  await choose(workflowFile)
  await page.getByRole('button', { name: 'Choose workflow…' }).click()
  await expect(page.getByText('pet-walk-api.json')).toBeVisible()

  // Make it: the pet's own cut-out goes to the stand-in; the frames come back as an AI-generated animation.
  await page.getByLabel('Name', { exact: true }).fill('AI hop')
  await page.getByLabel('What should your pet do?').fill('hopping happily')
  await page.getByRole('checkbox', { name: 'Remove the background from each frame' }).uncheck()
  await page.getByRole('button', { name: 'Make animation' }).click()
  await expect(page.getByTestId('generation-status')).toHaveText(/^Done\./, { timeout: 60_000 })
  expect(uploads[0]!.includes(Buffer.from('\x89PNG', 'latin1'))).toBe(true)
  expect(prompts[0]!['1']!.inputs.image).toBe('mypet_in.png')
  expect(prompts[0]!['2']!.inputs.text).toBe('hopping happily')

  await expect.poll(async () => (await getPet(page, petId)).animations.find((a) => a.name === 'AI hop')?.status, { timeout: 120_000 }).toBe('ready')
  const pet = await getPet(page, petId)
  const anim = pet.animations.find((a) => a.name === 'AI hop')!
  expect(anim.source).toBe('generated')
  expect(anim.approved).toBe(false)
  expect(anim.frameCount).toBe(frames.length)
  expect(pet.visualKind).not.toBe('ai-generated') // not used until approved
  if (shotDir) await page.screenshot({ path: join(shotDir, 'generate.png'), fullPage: true })

  // Stopping a run asks ComfyUI to drop it and adds nothing.
  hold = true
  await page.getByLabel('Name', { exact: true }).fill('AI stopped')
  await page.getByRole('button', { name: 'Make animation' }).click()
  await expect(page.getByTestId('generation-status')).toHaveText(/ComfyUI is making the animation/, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByTestId('generation-status')).toHaveText('Stopped. Nothing was added.')
  expect(stops).toEqual(['/queue', '/interrupt'])
  expect((await getPet(page, petId)).animations.some((a) => a.name === 'AI stopped')).toBe(false)
})
