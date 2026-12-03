import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const appDir = resolve(__dirname, '..')
const shotDir = process.env.MYPET_SCREENSHOT_DIR

interface PetWindowInfo {
  bounds: { x: number; y: number; width: number; height: number }
  workArea: { x: number; y: number; width: number; height: number }
  visible: boolean
  onTop: boolean
}

async function launch(dataDir: string): Promise<ElectronApplication> {
  const args = ['.']
  // Linux test machines only: Chromium refuses to start as root, and Ubuntu 24.04 CI runners
  // block its sandbox through AppArmor. The product itself never disables the sandbox.
  if (process.platform === 'linux' && (process.getuid?.() === 0 || process.env.CI)) args.push('--no-sandbox')
  return electron.launch({
    args,
    cwd: appDir,
    env: { ...process.env, MYPET_DATA_DIR: dataDir, ELECTRON_RENDERER_URL: '' },
  })
}

async function petWindow(app: ElectronApplication): Promise<PetWindowInfo | null> {
  return app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().endsWith('(desktop pet)'))
    if (!win) return null
    const bounds = win.getBounds()
    return {
      bounds,
      workArea: screen.getDisplayMatching(bounds).workArea,
      visible: win.isVisible(),
      onTop: win.isAlwaysOnTop(),
    }
  })
}

async function petPage(app: ElectronApplication): Promise<Page> {
  const find = (): Page | undefined => app.windows().find((p) => p.url().includes('/pet/index.html'))
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true)
  return find() as Page
}

async function mainPage(app: ElectronApplication): Promise<Page> {
  const find = (): Page | undefined => app.windows().find((p) => p.url().includes('/app/index.html'))
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true)
  const page = find() as Page
  await page.waitForLoadState('domcontentloaded')
  return page
}

async function waitForPetVisible(app: ElectronApplication): Promise<PetWindowInfo> {
  await expect.poll(async () => (await petWindow(app))?.visible ?? false, { timeout: 15_000 }).toBe(true)
  return (await petWindow(app)) as PetWindowInfo
}

let dataDir: string
let app: ElectronApplication | null = null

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

test('first run: home page, honest "coming soon" state, data in the chosen folder', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await expect(page.getByRole('heading', { name: 'Your pet, on your desktop' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create My Pet' })).toBeDisabled()
  await expect(page.getByText('Coming in the next update (milestone 1B)')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try the sample pet' })).toBeVisible()
  await expect(page.getByText('No pet on your desktop yet.')).toBeVisible()
  expect(existsSync(join(dataDir, 'db', 'mypet.db'))).toBe(true)
  expect(existsSync(join(dataDir, 'electron'))).toBe(true)
  expect(await petWindow(app)).toBeNull()
  if (shotDir) await page.screenshot({ path: join(shotDir, 'home-first-run.png') })
})

test('sample pet appears in a transparent window resting on the taskbar edge', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  const info = await waitForPetVisible(app)

  expect(info.onTop).toBe(true)
  // Feet on the bottom of the work area (just above the taskbar), default 82% across.
  expect(info.bounds.y + info.bounds.height).toBe(info.workArea.y + info.workArea.height)
  const centre = info.bounds.x + info.bounds.width / 2
  const expected = info.workArea.x + info.workArea.width * 0.82
  expect(Math.abs(centre - expected)).toBeLessThanOrEqual(1)
  // 180 px tall pet plus a 12 px margin above it.
  expect(info.bounds.height).toBe(192)

  const pet = await petPage(app)
  await expect(pet.locator('body')).toHaveAttribute('data-renderer', /^(pixi|dom)$/)
  const bg = await pet.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor])
  expect(bg).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'])

  // The pixels around the pet are fully transparent and the pet itself is opaque.
  const alpha = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().endsWith('(desktop pet)'))!
    const img = await win.webContents.capturePage()
    const { width, height } = img.getSize()
    const bmp = img.toBitmap() // BGRA
    const a = (x: number, y: number): number => bmp[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] ?? -1
    return { corner: a(2, 2), centre: a(width / 2, height * 0.6), width, height, png: img.toPNG().toString('base64') }
  })
  if (shotDir) writeFileSync(join(shotDir, 'pet-window-capture.png'), Buffer.from(alpha.png, 'base64'))
  expect(alpha.corner).toBe(0)
  expect(alpha.centre).toBeGreaterThan(200)

  await expect(page.getByText('On your desktop', { exact: true }).first()).toBeVisible()
  if (shotDir) await page.screenshot({ path: join(shotDir, 'home-with-pet.png') })
})

test('settings and pet placement persist across restarts', async () => {
  app = await launch(dataDir)
  let page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)

  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Keep pet on top of other windows' }).click()
  await page.getByLabel('Size').fill('1.5')
  await expect.poll(async () => (await petWindow(app!))?.bounds.height).toBe(282) // 270 + 12
  await expect.poll(async () => (await petWindow(app!))?.onTop).toBe(false)

  // Move the window, then report a finished drag through the real pet-window IPC.
  await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().endsWith('(desktop pet)'))!
    const wa = screen.getPrimaryDisplay().workArea
    const b = win.getBounds()
    win.setBounds({ x: wa.x + 100, y: wa.y + 200, width: b.width, height: b.height })
  })
  const pet = await petPage(app)
  await pet.evaluate(() => {
    window.petHost.dragStart()
    window.petHost.dragEnd()
  })
  await expect.poll(async () => (await petWindow(app!))?.bounds.x).toBeGreaterThan(0)
  const before = (await petWindow(app)) as PetWindowInfo
  if (shotDir) await page.screenshot({ path: join(shotDir, 'settings.png'), fullPage: true })
  await app.close()

  app = await launch(dataDir)
  page = await mainPage(app)
  const after = await waitForPetVisible(app)
  expect(after.onTop).toBe(false)
  expect(after.bounds).toEqual(before.bounds)
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('switch', { name: 'Keep pet on top of other windows' })).toHaveAttribute('aria-checked', 'false')

  // Reset puts it back in the default corner and keeps the size.
  await page.getByRole('button', { name: 'Reset position' }).click()
  await expect
    .poll(async () => {
      const i = (await petWindow(app!)) as PetWindowInfo
      return i.bounds.y + i.bounds.height === i.workArea.y + i.workArea.height && i.bounds.height === 282
    })
    .toBe(true)
})

test('Ctrl + scroll over the pet resizes it; scrolling without Ctrl does not', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  const start = await waitForPetVisible(app)
  const pet = await petPage(app)
  const size = await pet.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
  await pet.mouse.move(size.w / 2, size.h * 0.6)
  await pet.mouse.wheel(0, -100)
  await pet.waitForTimeout(300)
  expect((await petWindow(app))?.bounds.height).toBe(start.bounds.height)
  await pet.keyboard.down('Control')
  await pet.mouse.wheel(0, -100)
  await pet.keyboard.up('Control')
  await expect.poll(async () => (await petWindow(app!))?.bounds.height).toBe(210) // 1.1 × 180 = 198 + 12
  const after = (await petWindow(app)) as PetWindowInfo
  // Resizing keeps the feet where they were.
  expect(after.bounds.y + after.bounds.height).toBe(start.bounds.y + start.bounds.height)
})

test('closing the main window keeps the app and the pet running', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows().find((w) => !w.getTitle().endsWith('(desktop pet)'))?.close()
  })
  await expect.poll(async () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  expect((await petWindow(app))?.visible).toBe(true)
  // Opening the app again (tray click / second launch) recreates the window on the same data.
  await app.evaluate(({ app: electronApp }) => electronApp.emit('second-instance'))
  const page2 = await mainPage(app)
  await expect(page2.getByText('On your desktop', { exact: true }).first()).toBeVisible()
})

test('hiding the pet and click-through mode are applied and remembered', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  await page.getByRole('switch', { name: 'Show on desktop' }).click()
  await expect.poll(async () => await petWindow(app!)).toBeNull()
  await page.getByRole('switch', { name: 'Show on desktop' }).click()
  await waitForPetVisible(app)

  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('switch', { name: 'Let clicks pass through pet' }).click()
  const pet = await petPage(app)
  // In click-through mode the pet ignores pointer input, so Ctrl + scroll does nothing.
  const h = (await petWindow(app))?.bounds.height
  await pet.keyboard.down('Control')
  await pet.mouse.wheel(0, -100)
  await pet.keyboard.up('Control')
  await pet.waitForTimeout(300)
  expect((await petWindow(app))?.bounds.height).toBe(h)
  const stored = await page.evaluate(() => window.mypet.getSettings())
  expect(stored.display.interaction).toBe('click-through')
})

test('renderer isolation: no Node access, validated IPC, guarded asset protocol, blocked navigation', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const pet = await petPage(app)

  for (const p of [page, pet]) {
    expect(await p.evaluate(() => [typeof (globalThis as { require?: unknown }).require, typeof (globalThis as { process?: unknown }).process])).toEqual([
      'undefined',
      'undefined',
    ])
  }
  // The pet window has no access to the app API.
  expect(await pet.evaluate(() => typeof (window as { mypet?: unknown }).mypet)).toBe('undefined')

  const errors = await page.evaluate(async () => {
    const out: string[] = []
    const tryIt = async (fn: () => Promise<unknown>): Promise<void> => {
      try {
        await fn()
        out.push('accepted')
      } catch {
        out.push('rejected')
      }
    }
    // @ts-expect-error invalid on purpose
    await tryIt(() => window.mypet.updateSettings({ display: { interaction: 'sideways' } }))
    // @ts-expect-error invalid on purpose
    await tryIt(() => window.mypet.updateSettings({ evil: true }))
    await tryIt(() => window.mypet.activatePet('../../etc/passwd'))
    await tryIt(() => window.mypet.updatePlacement({ petId: crypto.randomUUID(), scale: 50 }))
    return out
  })
  expect(errors).toEqual(['rejected', 'rejected', 'rejected', 'rejected'])

  const fetches = await page.evaluate(async () => {
    const status = async (u: string): Promise<string> => {
      try {
        const r = await fetch(u)
        return `${r.status} ${r.headers.get('content-type') ?? ''}`.trim()
      } catch {
        return 'failed'
      }
    }
    return {
      ok: await status('mypet-asset://builtin/sample-chelsea/cutout.png'),
      json: await status('mypet-asset://builtin/sample-chelsea/pet.json'),
      traversal: await status('mypet-asset://builtin/sample-chelsea/%2e%2e/%2e%2e/package.json'),
      otherRoot: await status('mypet-asset://system/hosts.png'),
    }
  })
  expect(fetches.ok).toBe('200 image/png')
  expect(fetches.json).toMatch(/^(404|failed)/)
  expect(fetches.traversal).toMatch(/^(404|failed)/)
  expect(fetches.otherRoot).toMatch(/^(404|failed)/)

  const url = page.url()
  await page.evaluate(() => {
    window.location.href = 'https://example.com/'
  })
  await page.waitForTimeout(500)
  expect(page.url()).toBe(url)
})
