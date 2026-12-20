import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { PetDetail } from '@mypet/shared-types'
import { launch, petPage, shotDir, waitForPetVisible } from './helpers'

/**
 * Animation Studio with the real worker and model: a video becomes an animation, which is checked,
 * approved and used for a behaviour; ready-made animations are imported. All media is SYNTHETIC,
 * made from the licensed sample cat (see e2e/fixtures/make_media.py).
 */
const repo = resolve(__dirname, '..', '..', '..')
const modelPath = [process.env.MYPET_MODEL_PATH, join(repo, '.models', 'birefnet-general-lite.onnx'), join(homedir(), '.cache', 'mypet-models', 'birefnet-general-lite.onnx')].find(
  (p): p is string => !!p && existsSync(p),
)
const python = process.env.MYPET_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')
const cutout = join(repo, 'assets', 'builtin-pets', 'sample-chelsea', 'cutout.png')
const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

function hasFfmpegVp9(): boolean {
  try {
    return execFileSync('ffmpeg', ['-hide_banner', '-encoders'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().includes('libvpx-vp9')
  } catch {
    return false
  }
}

let dataDir: string
let workDir: string
let app: ElectronApplication | null = null

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
  workDir = mkdtempSync(join(tmpdir(), 'mypet-media-'))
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

const getPet = (page: Page, id: string): Promise<PetDetail> => page.evaluate((petId) => window.mypet.getPet(petId), id)

async function frameAlpha(page: Page, url: string): Promise<{ corner: number; max: number }> {
  return page.evaluate(async (u) => {
    const bmp = await createImageBitmap(await (await fetch(u, { cache: 'no-store' })).blob())
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D
    ctx.drawImage(bmp, 0, 0)
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data
    let max = 0
    for (let i = 3; i < d.length; i += 4) max = Math.max(max, d[i] as number)
    return { corner: d[3] as number, max }
  }, url)
}

test('Animation Studio: video to animation, approve, behaviours, imports, desktop preview, deleting', async () => {
  test.skip(!modelPath, 'The background removal model is not available on this machine.')
  test.setTimeout(600_000)

  const videoFile = join(workDir, 'walk.mp4')
  const apngFile = join(workDir, 'bob.png')
  const framesDir = join(workDir, 'frames')
  const fixture = join(__dirname, 'fixtures', 'make_media.py')
  execFileSync(python, [fixture, 'video', cutout, videoFile])
  execFileSync(python, [fixture, 'apng', cutout, apngFile])
  execFileSync(python, [fixture, 'frames', cutout, framesDir])
  const videoSha = sha(videoFile)

  app = await launch(dataDir, { MYPET_MODEL_PATH: modelPath as string })
  const page = await app.firstWindow()
  const pageErrors: string[] = []
  page.on('pageerror', (e) => pageErrors.push(e.stack ?? e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(m.text())
  })
  // Keep the pet from choosing its own behaviours, so the checks below see only what the test asks for.
  await page.evaluate(() => window.mypet.updateSettings({ activity: { autonomous: false, sleepWhenAway: false } }))
  const petId = await page.evaluate(
    async () =>
      (
        await window.mypet.createPet({
          name: 'Pepper',
          species: 'cat',
          breed: null,
          sex: null,
          birthday: null,
          ageNote: null,
          personality: 'playful',
          activityLevel: 3,
          restingSpot: 'taskbar',
          notes: null,
        })
      ).id,
  )

  // 1. Studio, reached from the navigation.
  await page.getByRole('navigation').getByRole('button', { name: 'Animation Studio' }).click()
  await page.getByRole('button', { name: /Pepper/ }).click()
  await expect(page.getByRole('heading', { name: 'Animation Studio · Pepper' })).toBeVisible()

  // 2. Add the video (the file chooser can't be driven from a test; this is the drop zone's call).
  expect(await page.evaluate(([id, f]) => window.mypet.addVideos(id, [f]), [petId, videoFile] as const)).toEqual({ added: 1, problems: [] })
  const dupe = await page.evaluate(([id, f]) => window.mypet.addVideos(id, [f]), [petId, videoFile] as const)
  expect(dupe.problems[0]).toContain('already one of')
  await expect(page.getByTestId('video-card')).toHaveAttribute('data-thumbs', 'ready', { timeout: 120_000 })
  let pet = await getPet(page, petId)
  const media = pet.media.find((m) => m.kind === 'video')!
  expect(Math.abs((media.durationMs ?? 0) - 3000)).toBeLessThanOrEqual(150)
  expect([media.width, media.height]).toEqual([640, 360])
  expect(Math.round(media.fps ?? 0)).toBe(15)
  expect(media.thumbs.length).toBeGreaterThanOrEqual(10)

  // 3. Make an animation from the first half second, at 8 frames per second.
  await page.getByRole('button', { name: 'Make an animation' }).click()
  const clip = page.getByRole('dialog', { name: 'Make an animation from "walk.mp4"' })
  await expect(clip.getByTestId('clip-preview')).toBeVisible()
  await clip.getByRole('spinbutton', { name: 'End' }).fill('0.5')
  await clip.getByRole('button', { name: 'Walking', exact: true }).click()
  await clip.getByRole('radio', { name: '8 fps' }).click()
  await expect(clip.getByText('4 frames')).toBeVisible()
  if (shotDir) await page.screenshot({ path: join(shotDir, 'studio-clip.png') })
  await clip.getByRole('button', { name: 'Make animation' }).click()
  await expect(clip).toBeHidden()
  const card = page.getByTestId('animation-card').first()
  await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 420_000 })
  await expect(card).toHaveAttribute('data-approved', 'false')

  pet = await getPet(page, petId)
  const walk = pet.animations.find((a) => a.name === 'Walking')!
  expect(walk.source).toBe('video')
  expect(walk.origin).toBe('walk.mp4, 0.0–0.5 s')
  expect(walk.frameCount).toBeGreaterThanOrEqual(2)
  expect(walk.frameCount).toBeLessThanOrEqual(4)
  expect(walk.request?.fps).toBe(8)
  const alpha = await frameAlpha(page, walk.frameUrls[0] as string)
  expect(alpha.corner).toBe(0)
  expect(alpha.max).toBeGreaterThan(240)
  expect(pet.visualKind).not.toBe('video') // not used until approved

  // 4. Check it and approve it for walking.
  await card.getByRole('button', { name: 'Check and approve' }).click()
  const editor = page.getByRole('dialog', { name: 'Check "Walking"' })
  await expect(editor.getByTestId('animation-player')).toHaveAttribute('data-frames', String(walk.frameCount))
  await editor.getByLabel('Use it for').selectOption('walk')
  if (shotDir) await page.screenshot({ path: join(shotDir, 'studio-editor.png') })
  await editor.getByRole('button', { name: 'Looks good, use it' }).click()
  await expect(editor).toBeHidden()
  await expect.poll(async () => (await getPet(page, petId)).behaviors.walk?.id).toBe(walk.id)
  pet = await getPet(page, petId)
  expect(pet.animations.find((a) => a.id === walk.id)?.approved).toBe(true)
  expect(pet.visualKind).toBe('video')
  await expect(page.getByText('Real movement from video', { exact: true })).toBeVisible()

  // 5. Imports: an animated PNG (kept transparent) and numbered frames.
  const bobId = await page.evaluate(
    ([id, f]) => window.mypet.importAnimation(id, { kind: 'animated', paths: [f], name: 'Bob', fps: null, removeBackground: false }),
    [petId, apngFile] as const,
  )
  const frames = readdirSync(framesDir)
    .sort()
    .map((f) => join(framesDir, f))
  const framesId = await page.evaluate(
    ([id, files]) => window.mypet.importAnimation(id, { kind: 'frames', paths: files, name: 'Frames', fps: 10, removeBackground: false }),
    [petId, frames] as const,
  )
  await expect
    .poll(async () => (await getPet(page, petId)).animations.filter((a) => a.status === 'ready').length, { timeout: 120_000 })
    .toBe(3)
  pet = await getPet(page, petId)
  const bob = pet.animations.find((a) => a.id === bobId)!
  expect(bob.frameCount).toBe(6)
  expect(bob.fps).toBe(10)
  expect(bob.origin).toBe('bob.png')
  expect(pet.animations.find((a) => a.id === framesId)?.frameCount).toBe(6)
  expect((await frameAlpha(page, bob.frameUrls[0] as string)).corner).toBe(0)
  // A finished animation is never re-made in place (that could replace approved frames).
  await expect(page.evaluate((id) => window.mypet.retryAnimation(id), framesId)).rejects.toThrow(/Only an animation that failed/)

  // 6. A transparent WebM, decoded in the app (only where ffmpeg can make one for the test).
  if (hasFfmpegVp9()) {
    const webm = join(workDir, 'bob.webm')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '10', '-i', join(framesDir, 'bob_%d.png'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', webm])
    await page.getByRole('button', { name: 'Import…' }).click()
    const dlg = page.getByRole('dialog', { name: 'Import an animation' })
    await dlg.getByRole('radio', { name: 'Transparent video' }).click()
    await dlg.getByTestId('webm-input').setInputFiles(webm)
    await expect(dlg.getByTestId('import-chosen')).toHaveText('bob.webm')
    await dlg.getByLabel(/Frames per second/).fill('10')
    await dlg.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(dlg).toBeHidden({ timeout: 60_000 })
    await expect.poll(async () => (await getPet(page, petId)).animations.filter((a) => a.status === 'ready').length, { timeout: 120_000 }).toBe(4)
    const fromWebm = (await getPet(page, petId)).animations.find((a) => a.origin === 'bob.webm (transparent video)')!
    expect(fromWebm.frameCount).toBeGreaterThanOrEqual(5)
    expect((await frameAlpha(page, fromWebm.frameUrls[0] as string)).corner).toBe(0)
    console.log('[studio] transparent WebM step ran')
  } else {
    test.info().annotations.push({ type: 'skipped-step', description: 'Transparent WebM import: ffmpeg with libvpx-vp9 is not installed here.' })
    console.log('[studio] transparent WebM step skipped: ffmpeg with libvpx-vp9 is not installed here')
  }

  // 7. Use "Bob" for idle, put the pet on the desktop, and preview walking there.
  await page.evaluate((id) => window.mypet.updateAnimation(id, { approved: true }), bobId)
  await page.evaluate(([id, a]) => window.mypet.assignBehavior(id, 'idle', { kind: 'animation', id: a }), [petId, bobId] as const)
  await page.evaluate((id) => window.mypet.setPetActive(id, true), petId)
  await waitForPetVisible(app)
  const petWin = await petPage(app)
  await expect(petWin.locator('body')).toHaveAttribute('data-asset', `anim:${bobId}`)
  await page.getByTestId('behavior-walk').getByRole('button', { name: 'Preview' }).click()
  await expect(petWin.locator('body')).toHaveAttribute('data-asset', `anim:${walk.id}`)
  await expect(petWin.locator('body')).toHaveAttribute('data-asset', `anim:${bobId}`, { timeout: 25_000 })
  if (shotDir) await page.screenshot({ path: join(shotDir, 'studio.png'), fullPage: true })

  // 8. Trims are checked against the frames there are.
  await page.evaluate((id) => window.mypet.updateAnimation(id, { trimStart: 1 }), bobId)
  await expect(page.evaluate((id) => window.mypet.updateAnimation(id, { trimStart: 6 }), bobId)).rejects.toThrow(/after the last frame/)

  // 9. Removing the video keeps the animation made from it, and never touches the user's file.
  await page.getByRole('button', { name: 'Delete walk.mp4' }).click()
  await page.getByRole('dialog', { name: 'Remove "walk.mp4"?' }).getByRole('button', { name: 'Remove video' }).click()
  await expect(page.getByTestId('video-card')).toHaveCount(0)
  pet = await getPet(page, petId)
  const kept = pet.animations.find((a) => a.id === walk.id)!
  expect(kept.status).toBe('ready')
  expect(kept.mediaId).toBeNull()
  expect(kept.origin).toBe('a deleted video, 0.0–0.5 s')
  expect(readdirSync(join(dataDir, 'pets', petId, 'originals')).some((f) => f.endsWith('.mp4'))).toBe(false)
  expect(sha(videoFile)).toBe(videoSha)

  // 10. Deleting an animation clears the behaviour that used it.
  await page.getByRole('button', { name: 'Delete Bob', exact: true }).click()
  await page.getByRole('dialog', { name: 'Delete "Bob"?' }).getByRole('button', { name: 'Delete animation' }).click()
  await expect.poll(async () => (await getPet(page, petId)).behaviors.idle).toBeUndefined()
  expect(existsSync(join(dataDir, 'pets', petId, 'animations', bobId))).toBe(false)
  await expect(petWin.locator('body')).toHaveAttribute('data-asset', /^anim:/)
  expect(pageErrors).toEqual([])
})
