import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const appDir = resolve(__dirname, '..')
export const shotDir = process.env.MYPET_SCREENSHOT_DIR

export interface PetWindowInfo {
  bounds: { x: number; y: number; width: number; height: number }
  workArea: { x: number; y: number; width: number; height: number }
  visible: boolean
  onTop: boolean
}

export async function launch(dataDir: string, extraEnv: Record<string, string> = {}): Promise<ElectronApplication> {
  const args = ['.']
  // Linux test machines only: Chromium refuses to start as root, and Ubuntu 24.04 CI runners
  // block its sandbox through AppArmor. The product itself never disables the sandbox.
  if (process.platform === 'linux' && (process.getuid?.() === 0 || process.env.CI)) args.push('--no-sandbox')
  return electron.launch({
    args,
    cwd: appDir,
    env: { ...process.env, MYPET_DATA_DIR: dataDir, ELECTRON_RENDERER_URL: '', ...extraEnv },
  })
}

export async function petWindow(app: ElectronApplication): Promise<PetWindowInfo | null> {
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

export async function petPage(app: ElectronApplication): Promise<Page> {
  const find = (): Page | undefined => app.windows().find((p) => p.url().includes('/pet/index.html'))
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true)
  return find() as Page
}

export async function mainPage(app: ElectronApplication): Promise<Page> {
  const find = (): Page | undefined => app.windows().find((p) => p.url().includes('/app/index.html'))
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true)
  const page = find() as Page
  await page.waitForLoadState('domcontentloaded')
  return page
}

export async function waitForPetVisible(app: ElectronApplication): Promise<PetWindowInfo> {
  await expect.poll(async () => (await petWindow(app))?.visible ?? false, { timeout: 15_000 }).toBe(true)
  return (await petWindow(app)) as PetWindowInfo
}


/** A short generated tone as a WAV file (no recording). */
export function toneWav(file: string): void {
  const rate = 8000
  const samples = rate / 4
  const data = Buffer.alloc(samples * 2)
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 440) * 8000), i * 2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0, 'latin1')
  h.writeUInt32LE(36 + data.length, 4)
  h.write('WAVEfmt ', 8, 'latin1')
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * 2, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36, 'latin1')
  h.writeUInt32LE(data.length, 40)
  writeFileSync(file, Buffer.concat([h, data]))
}
