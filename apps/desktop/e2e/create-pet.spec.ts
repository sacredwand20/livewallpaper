import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, petPage, petWindow, shotDir, waitForPetVisible } from './helpers'

/**
 * The whole "Create My Pet" flow with the real background-removal worker and model. Runs only
 * where the model is available (CI downloads it; see .github/workflows/ci.yml). The test photo is
 * SYNTHETIC: the licensed sample cat pasted onto a generated background.
 */
const repo = resolve(__dirname, '..', '..', '..')
const modelPath = [process.env.MYPET_MODEL_PATH, join(repo, '.models', 'birefnet-general-lite.onnx'), join(homedir(), '.cache', 'mypet-models', 'birefnet-general-lite.onnx')].find(
  (p): p is string => !!p && existsSync(p),
)
const python = process.env.MYPET_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')

const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

let dataDir: string
let workDir: string
let app: ElectronApplication | null = null

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
  workDir = mkdtempSync(join(tmpdir(), 'mypet-photos-'))
})
test.afterEach(async ({}, testInfo) => {
  await app?.close().catch(() => undefined)
  app = null
  const log = join(dataDir, 'logs', 'main.log')
  if (testInfo.status !== testInfo.expectedStatus && existsSync(log)) {
    await testInfo.attach('main.log', { body: readFileSync(log, 'utf8'), contentType: 'text/plain' })
  }
  rmSync(dataDir, { recursive: true, force: true })
  rmSync(workDir, { recursive: true, force: true })
})

/** Alpha values of a pose's cut-out, read in the renderer. */
async function cutoutAlpha(page: Page, url: string): Promise<{ w: number; h: number; corner: number; max: number; coverage: number }> {
  return page.evaluate(async (u) => {
    const bmp = await createImageBitmap(await (await fetch(u, { cache: 'no-store' })).blob())
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D
    ctx.drawImage(bmp, 0, 0)
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data
    let max = 0
    let opaque = 0
    for (let i = 3; i < d.length; i += 4) {
      max = Math.max(max, d[i] as number)
      if ((d[i] as number) > 200) opaque++
    }
    return { w: bmp.width, h: bmp.height, corner: d[3] as number, max, coverage: opaque / (bmp.width * bmp.height) }
  }, url)
}

test('Create My Pet: profile, photo, automatic cut-out, manual touch-up, activate, delete', async () => {
  test.skip(!modelPath, 'The background removal model is not available on this machine.')
  test.setTimeout(420_000)

  const photo = join(workDir, 'synthetic-cat.jpg')
  execFileSync(python, [join(__dirname, 'fixtures', 'make_scene.py'), join(repo, 'assets', 'builtin-pets', 'sample-chelsea', 'cutout.png'), photo])
  const photoSha = sha(photo)

  app = await launch(dataDir, { MYPET_MODEL_PATH: modelPath as string })
  const page = await app.firstWindow()

  // 1. Profile
  await page.getByRole('main').getByRole('button', { name: 'Create My Pet' }).click()
  await page.getByLabel("Your pet's name").fill('Biscuit')
  await page.getByRole('radio', { name: /Curious/ }).check({ force: true })
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Add photos of Biscuit' })).toBeVisible()
  await expect(page.getByText('Background removal runs on this computer. Your photos are not uploaded anywhere.')).toBeVisible({ timeout: 120_000 })

  // 2. Photo (the file chooser can't be driven from a test, so use the same API the drop zone uses)
  const petId = await page.evaluate(async () => (await window.mypet.listPets()).find((p) => p.name === 'Biscuit')?.id)
  expect(petId).toBeTruthy()
  const added = await page.evaluate(([id, p]) => window.mypet.addPhotos(id, [p]), [petId as string, photo] as const)
  expect(added).toEqual({ added: 1, problems: [] })
  const dupe = await page.evaluate(([id, p]) => window.mypet.addPhotos(id, [p]), [petId as string, photo] as const)
  expect(dupe.added).toBe(0)
  expect(dupe.problems[0]).toContain('already one of')

  await expect(page.getByTestId('pose-card').first()).toHaveAttribute('data-status', 'ready', { timeout: 300_000 })
  if (shotDir) await page.screenshot({ path: join(shotDir, 'create-photos.png') })

  // The app works on a copy; the user's file is untouched.
  expect(sha(photo)).toBe(photoSha)
  const originals = readdirSync(join(dataDir, 'pets', petId as string, 'originals'))
  expect(originals).toHaveLength(1)
  expect(sha(join(dataDir, 'pets', petId as string, 'originals', originals[0] as string))).toBe(photoSha)

  let pet = await page.evaluate((id) => window.mypet.getPet(id), petId as string)
  const pose = pet.poses[0]!
  expect(pose.isMain).toBe(true)
  expect([pose.sourceWidth, pose.sourceHeight]).toEqual([640, 480])
  // The cat (402 × 300 at 120,140) was found, and the background is transparent.
  const auto = await cutoutAlpha(page, pose.cutoutUrl as string)
  expect(Math.abs(auto.w - 402)).toBeLessThanOrEqual(30)
  expect(Math.abs(auto.h - 300)).toBeLessThanOrEqual(30)
  expect(auto.corner).toBe(0)
  expect(auto.max).toBeGreaterThan(240)
  expect(auto.coverage).toBeGreaterThan(0.3)

  // 3. Review, then touch up by hand: erase the left third of the cat.
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'Does this look right?' })).toBeVisible()
  await page.getByRole('button', { name: 'Fix the edges…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit photo of Biscuit' })
  await dialog.getByRole('radio', { name: 'Touch up by hand' }).click()
  const canvas = dialog.locator('canvas')
  await expect(canvas).toBeVisible()
  await page.waitForTimeout(500) // first layout + fit
  const box = (await canvas.boundingBox())!
  const z = Math.min(box.width / 640, box.height / 480) * 0.95
  const ox = box.x + (box.width - 640 * z) / 2
  const oy = box.y + (box.height - 480 * z) / 2
  await dialog.getByLabel('Brush size').fill('30')
  await dialog.getByLabel('Brush softness').fill('0')
  for (let x = 100; x <= 260; x += 8) {
    await page.mouse.move(ox + x * z, oy + 120 * z)
    await page.mouse.down()
    await page.mouse.move(ox + x * z, oy + 460 * z, { steps: 8 })
    await page.mouse.up()
  }
  if (shotDir) await page.screenshot({ path: join(shotDir, 'background-editor.png') })
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect
    .poll(async () => (await page.evaluate((id) => window.mypet.getPet(id), petId as string)).poses[0]!.cutoutWidth, { timeout: 120_000 })
    .toBeLessThan(auto.w * 0.8)
  pet = await page.evaluate((id) => window.mypet.getPet(id), petId as string)
  const edited = await cutoutAlpha(page, pet.poses[0]!.cutoutUrl as string)
  expect(edited.corner).toBe(0)
  expect(edited.max).toBeGreaterThan(240)
  expect(edited.coverage).toBeGreaterThan(0.3)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  // 4. Motion, then onto the desktop
  await page.getByRole('button', { name: 'Looks good' }).click()
  await page.getByText('Gentle breathing').click()
  await page.getByRole('button', { name: 'Put Biscuit on my desktop' }).click()
  await waitForPetVisible(app)
  await expect(page.getByRole('heading', { name: 'Biscuit', level: 1 })).toBeVisible()
  await expect(page.getByText('Photo with simulated motion', { exact: true })).toBeVisible()
  const pets = await page.evaluate(() => window.mypet.listPets())
  const summary = pets.find((p) => p.id === petId)!
  expect(summary.visualKind).toBe('simulated-photo')
  expect(summary.isActive).toBe(true)

  const petWin = await petPage(app)
  await expect(petWin.locator('body')).toHaveAttribute('data-renderer', /^(pixi|dom)$/)
  const capture = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().endsWith('(desktop pet)'))!
    const img = await win.webContents.capturePage()
    const bmp = img.toBitmap()
    let max = 0
    for (let i = 3; i < bmp.length; i += 4) max = Math.max(max, bmp[i] as number)
    return { corner: bmp[3], max }
  })
  expect(capture.corner).toBe(0)
  expect(capture.max).toBeGreaterThan(200)
  if (shotDir) await page.screenshot({ path: join(shotDir, 'pet-detail.png'), fullPage: true })

  // 5. Duplicate: a separate pet with its own files; deleting the copy leaves Biscuit whole.
  await page.getByRole('button', { name: 'Duplicate Biscuit' }).click()
  await expect(page.getByRole('heading', { name: 'Biscuit (copy)', level: 1 })).toBeVisible()
  const copy = (await page.evaluate(() => window.mypet.listPets())).find((p) => p.name === 'Biscuit (copy)')!
  expect(copy.isActive).toBe(false)
  expect(copy.visualKind).toBe('simulated-photo')
  expect(existsSync(join(dataDir, 'pets', copy.id, 'originals'))).toBe(true)
  await page.getByRole('button', { name: 'Delete Biscuit (copy)…' }).click()
  await page.getByRole('dialog', { name: 'Delete Biscuit (copy)?' }).getByRole('button', { name: 'Delete Biscuit (copy)' }).click()
  await expect(page.getByRole('heading', { name: 'My Pets' })).toBeVisible()
  expect(existsSync(join(dataDir, 'pets', copy.id))).toBe(false)
  expect(existsSync(join(dataDir, 'pets', petId as string, 'originals'))).toBe(true)
  await page.getByRole('button', { name: 'Open Biscuit' }).click()
  await expect(page.getByRole('heading', { name: 'Biscuit', level: 1 })).toBeVisible()

  // 6. Delete: the pet and the app's copies go; the user's photo stays.
  await page.getByRole('button', { name: 'Delete Biscuit…' }).click()
  await page.getByRole('dialog', { name: 'Delete Biscuit?' }).getByRole('button', { name: 'Delete Biscuit' }).click()
  await expect(page.getByRole('heading', { name: 'My Pets' })).toBeVisible()
  await expect.poll(async () => await petWindow(app!)).toBeNull()
  expect(existsSync(join(dataDir, 'pets', petId as string))).toBe(false)
  expect(sha(photo)).toBe(photoSha)
})
