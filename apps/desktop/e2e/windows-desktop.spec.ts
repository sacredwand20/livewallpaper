import { expect, test, type ElectronApplication } from '@playwright/test'
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appDir, launch, waitForPetVisible } from './helpers'

/**
 * Windows only: Desktop Only mode, checked from outside the app with a second copy of the desktop
 * helper, which reads the real window stacking order. Runs on the Windows CI runner (a Windows
 * Server desktop session), which is not the same as a physical PC (see the manual checklist).
 */
const helperExe = join(appDir, 'build', 'generated', 'helper', 'mypet-desktop-helper.exe')
test.skip(process.platform !== 'win32' || !existsSync(helperExe), 'Windows with the built desktop helper only.')

let dataDir: string
let app: ElectronApplication | null = null
let probe: ChildProcessWithoutNullStreams | null = null
let other: ChildProcess | null = null

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
})
test.afterEach(async ({}, testInfo) => {
  probe?.stdin.end()
  probe = null
  other?.kill()
  other = null
  await app?.close().catch(() => undefined)
  app = null
  const log = join(dataDir, 'logs', 'main.log')
  if (testInfo.status !== testInfo.expectedStatus && existsSync(log)) {
    const body = readFileSync(log, 'utf8')
    await testInfo.attach('main.log', { body, contentType: 'text/plain' })
    // Also in the CI log, in full (artifacts aren't always at hand).
    console.log(`[main.log]\n${body}`)
  }
  rmSync(dataDir, { recursive: true, force: true })
})

/** Ask our own copy of the helper something; it may only inspect, not move, the app's windows. */
function ask(cmd: string): Promise<Record<string, unknown>> {
  const p = probe as ChildProcessWithoutNullStreams
  return new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => reject(new Error(`The test's helper didn't answer "${cmd}" (exit code ${p.exitCode})`)), 8000)
    const onData = (d: Buffer): void => {
      buf += d.toString()
      for (const line of buf.split('\n')) {
        if (line.startsWith('{"id":"9"')) {
          p.stdout.off('data', onData)
          clearTimeout(timer)
          resolve(JSON.parse(line) as Record<string, unknown>)
        }
      }
    }
    p.stdout.on('data', onData)
    p.stdin.write(`9 ${cmd}\n`)
  })
}

test('Desktop Only keeps the pet behind other windows and above the desktop; turning it off puts it back on top', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  const info = await page.evaluate(() => window.mypet.getAppInfo())
  expect(info.desktopHelperAvailable).toBe(true)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const hwnd = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.getTitle().endsWith('(desktop pet)'))!
    const b = w.getNativeWindowHandle()
    return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString()
  })
  // Another app's ordinary window, opened after the pet.
  other = spawn('notepad.exe', [], { stdio: 'ignore' })
  probe = spawn(helperExe, ['0'], { stdio: ['pipe', 'pipe', 'pipe'] })
  await new Promise((r) => setTimeout(r, 2500))

  // Keep on top (the default): nothing ordinary is above the pet.
  expect(await ask(`is-behind ${hwnd}`)).toMatchObject({ ok: true, behind: false, topmost: true })

  await page.evaluate(() => window.mypet.updateSettings({ display: { desktopOnly: true } }))
  await expect.poll(async () => (await ask(`is-behind ${hwnd}`)).behind, { timeout: 10_000 }).toBe(true)
  expect(await ask(`is-behind ${hwnd}`)).toMatchObject({ aboveDesktop: true, topmost: false })
  await page.evaluate(() => window.mypet.updateSettings({ display: { desktopOnly: false } }))
  await expect.poll(async () => (await ask(`is-behind ${hwnd}`)).topmost, { timeout: 10_000 }).toBe(true)
  expect((await ask(`is-behind ${hwnd}`)).behind).toBe(false)
})

test('live wallpaper goes into the desktop wallpaper layer and comes out again', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const status = await page.evaluate(() => window.mypet.setWallpaperEnabled(true))
  expect(status.supported).toBe(true)
  await expect
    .poll(async () => {
      const s = await page.evaluate(() => window.mypet.wallpaperStatus())
      return s.displays.map((d) => `${d.state}${d.error ? `: ${d.error}` : ''}`)[0]
    }, { timeout: 20_000 })
    .toBe('live')
  const hwnd = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'MyPet live wallpaper')!
    const b = w.getNativeWindowHandle()
    return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString()
  })
  probe = spawn(helperExe, ['0'], { stdio: ['pipe', 'pipe', 'pipe'] })
  await new Promise((r) => setTimeout(r, 1500))
  const parent = await ask(`parent-of ${hwnd}`)
  const s = await page.evaluate(() => window.mypet.wallpaperStatus())
  console.log(`[wallpaper] layout ${s.displays[0]?.layout}, parent ${String(parent.parent)}, root ${String(parent.root)}`)
  expect(['WorkerW', 'Progman']).toContain(parent.parent)
  // The Windows wallpaper was saved before anything else happened, so it can be restored.
  expect(s.original.saved).toBe(true)
  // The sample pet lives in the wallpaper too.
  await expect.poll(async () => (await page.evaluate(() => window.mypet.wallpaperActivity())).length).toBe(1)

  await page.evaluate(() => window.mypet.setWallpaperEnabled(false))
  await expect
    .poll(() => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.getTitle() === 'MyPet live wallpaper')))
    .toBe(false)
})
