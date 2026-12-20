import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { launch, mainPage, waitForPetVisible } from './helpers'

/**
 * Live wallpapers that every system can show: the Wallpapers page, a scene drawn by the app with
 * the sample pet living in it (in the labelled preview window), petting the pet there, and adding
 * a picture (copied, never changed; the same file twice is kept once). Putting the wallpaper behind
 * the desktop icons is Windows-only and is tested in windows-desktop.spec.ts.
 */
let dataDir: string
let app: ElectronApplication | null = null
const samplePicture = resolve(__dirname, '..', '..', '..', 'assets', 'builtin-pets', 'sample-chelsea', 'cutout.png')

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
})
test.afterEach(async ({}, testInfo) => {
  await app?.close().catch(() => undefined)
  app = null
  const log = join(dataDir, 'logs', 'main.log')
  if (testInfo.status !== testInfo.expectedStatus && existsSync(log)) {
    await testInfo.attach('main.log', { body: readFileSync(log, 'utf8'), contentType: 'text/plain' })
  }
  rmSync(dataDir, { recursive: true, force: true })
})

async function previewPage(app: ElectronApplication): Promise<Page> {
  const find = (): Page | undefined => app.windows().find((p) => p.url().includes('/wallpaper/index.html'))
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true)
  return find() as Page
}

/** The sky and ground colours, and a checksum of the whole scene (to see that it moves). */
function sample(page: Page): Promise<{ sky: number[]; ground: number[]; sum: number }> {
  return page.evaluate(() => {
    const c = document.querySelector('#background canvas') as HTMLCanvasElement
    const ctx = c.getContext('2d') as CanvasRenderingContext2D
    const all = ctx.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 0; i < all.length; i += 4) sum = (sum + all[i]! * 3 + all[i + 1]! * 5 + all[i + 2]! * 7) % 1_000_000_007
    const px = (fx: number, fy: number): number[] => [...ctx.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data.slice(0, 3)]
    return { sky: px(0.5, 0.02), ground: px(0.5, 0.97), sum }
  })
}

test('a scene wallpaper with the sample pet: preview window, petting, pictures added safely', async () => {
  app = await launch(dataDir)
  const page = await mainPage(app)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)

  await page.getByRole('button', { name: 'Wallpapers' }).click()
  await expect(page.getByRole('heading', { name: 'Live wallpaper', level: 1 })).toBeVisible()
  if (process.platform !== 'win32') {
    // Not available here, and the page says so instead of pretending.
    await expect(page.getByTestId('wallpaper-unsupported')).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Live wallpaper' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Restore original wallpaper' })).toBeDisabled()
  }

  await page.getByRole('button', { name: 'Add a wallpaper' }).click()
  await page.getByRole('button', { name: /^Starry night/ }).click()
  await expect(page.getByRole('dialog', { name: 'Edit “Starry night”' })).toBeVisible()
  // The pet on the desktop joins the new wallpaper by default.
  await expect(page.getByRole('checkbox', { name: 'Chelsea' })).toBeChecked()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByTestId('wallpaper-card')).toHaveCount(1)
  await expect(page.getByTestId('wallpaper-card')).toContainText('Scene: Starry night · 1 pet')

  await page.getByRole('button', { name: 'Preview' }).click()
  const wp = await previewPage(app)
  const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()))
  expect(title).toContain('Wallpaper preview (not your real wallpaper)')
  await expect(wp.locator('#preview-note')).toBeVisible()
  await expect(wp.locator('body')).toHaveAttribute('data-environment', 'night')
  await expect(wp.locator('body')).toHaveAttribute('data-pets', '1')

  // The scene is drawn (sky and ground differ) and it moves.
  const a = await sample(wp)
  expect(a.sky).not.toEqual(a.ground)
  await wp.waitForTimeout(700)
  expect((await sample(wp)).sum).not.toBe(a.sum)

  // The pet stands on the ground, inside the window.
  const box = (await wp.locator('.pet-box').boundingBox()) as { x: number; y: number; width: number; height: number }
  const size = await wp.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(size.w + 1)
  expect(box.y + box.height).toBeGreaterThan(size.h * 0.8)
  expect(box.y + box.height).toBeLessThanOrEqual(size.h + 13)
  await expect(wp.locator('.pet-box img')).toHaveCount(1)

  // Stroking the pet in the wallpaper pets it, like on the desktop.
  await page.evaluate(() => window.mypet.updateSettings({ activity: { autonomous: false } }))
  const y = box.y + box.height * 0.65
  const cx = box.x + box.width / 2
  await wp.mouse.move(cx, y)
  for (let i = 0; i < 6; i++) {
    await wp.mouse.move(cx + 25, y, { steps: 3 })
    await wp.mouse.move(cx - 25, y, { steps: 3 })
  }
  await expect(wp.locator('body')).toHaveAttribute('data-effect', 'hearts')
  await expect(wp.locator('.pet-box')).toHaveAttribute('data-behavior', 'petted')
  const activity = await page.evaluate(() => window.mypet.wallpaperActivity())
  expect(activity).toEqual([expect.objectContaining({ surface: 'preview', behavior: 'petted' })])

  // Changing the scene updates the open preview.
  const id = await page.evaluate(async () => (await window.mypet.listWallpapers())[0]!.id)
  await page.evaluate((wid) => window.mypet.updateWallpaper(wid, { environment: 'snow' }), id)
  await expect(wp.locator('body')).toHaveAttribute('data-environment', 'snow')

  // Your own picture: copied into the data folder, kept once, your file untouched.
  const pic = join(dataDir, 'my picture.png')
  writeFileSync(pic, readFileSync(samplePicture))
  const before = readFileSync(pic)
  const first = await page.evaluate((p) => window.mypet.importWallpaper(p), pic)
  expect(first).toMatchObject({ duplicate: false, profile: { name: 'my picture', kind: 'image' } })
  const second = await page.evaluate((p) => window.mypet.importWallpaper(p), pic)
  expect(second).toMatchObject({ duplicate: true, profile: { id: first.profile.id } })
  expect(readdirSync(join(dataDir, 'wallpapers'))).toHaveLength(1)
  expect(readFileSync(pic).equals(before)).toBe(true)
  const fake = join(dataDir, 'not really.png')
  writeFileSync(fake, 'MZ not a picture')
  await expect(page.evaluate((p) => window.mypet.importWallpaper(p), fake)).rejects.toThrow("isn't a picture or video")
  await expect(page.getByTestId('wallpaper-card')).toHaveCount(2)

  // The picture shows in the preview.
  await page.evaluate((wid) => window.mypet.previewWallpaper(wid), first.profile.id)
  const pv = await previewPage(app)
  await expect(pv.locator('body')).toHaveAttribute('data-kind', 'image')
  await expect(pv.locator('body')).toHaveAttribute('data-loaded', 'true')

  // Deleting removes MyPet's copy and closes the preview; your file stays.
  await page.evaluate((wid) => window.mypet.deleteWallpaper(wid), first.profile.id)
  await expect.poll(() => app!.windows().some((p) => p.url().includes('/wallpaper/index.html'))).toBe(false)
  expect(readdirSync(join(dataDir, 'wallpapers'))).toHaveLength(0)
  expect(existsSync(pic)).toBe(true)

  // Profiles are kept across restarts.
  await app.close()
  app = await launch(dataDir)
  const again = await mainPage(app)
  expect((await again.evaluate(() => window.mypet.listWallpapers())).map((w) => w.environment)).toEqual(['snow'])
})
