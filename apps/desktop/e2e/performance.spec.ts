import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppUsage, PerformancePreset } from '@mypet/shared-types'
import { launch, petPage, shotDir, waitForPetVisible } from './helpers'

/**
 * Performance presets reach the pet window; the usage line and the diagnostic report work. The CPU and memory
 * numbers printed here are real readings from app.getAppMetrics(), on whatever machine runs the test (in CI: a
 * virtual display with software rendering, so they say little about a real PC).
 */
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

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()

test('performance presets, measured use, and the diagnostic report', async ({}, testInfo) => {
  test.setTimeout(180_000)
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  await page.evaluate(async () => {
    await window.mypet.createPet({ name: 'Biscuit', species: 'dog', breed: null, sex: null, birthday: null, ageNote: null, personality: 'calm', activityLevel: 3, restingSpot: 'taskbar', notes: null })
  })
  const pet = await petPage(app)
  await expect.poll(() => pet.evaluate(() => document.body.dataset.preset)).toBe('balanced')

  // The preset reaches the pet window and caps how often it draws.
  await nav(page, 'Settings')
  const usage = page.getByTestId('app-usage')
  await expect(usage).toHaveText(/^MyPet is using \d+\.\d% of one processor core and \d+ MB of memory right now \(Balanced\)\.$/, { timeout: 10_000 })
  await page.getByRole('radio', { name: 'Low' }).click()
  await expect.poll(() => pet.evaluate(() => document.body.dataset.preset)).toBe('low')
  expect(Number(await pet.evaluate(() => document.body.dataset.fps))).toBeLessThanOrEqual(12)
  await expect(usage).toContainText('(Low)', { timeout: 10_000 })
  await page.getByRole('radio', { name: 'High' }).click()
  await expect.poll(() => pet.evaluate(() => document.body.dataset.preset)).toBe('high')
  expect((await page.evaluate(() => window.mypet.getSettings())).performance).toEqual({ preset: 'high', batterySaver: true })

  // Real readings for each preset (sample pet on the desktop, 8 s each after settling).
  const readings: Record<string, { cpuPercent: number; memoryMB: number }> = {}
  for (const preset of ['low', 'balanced', 'high'] as PerformancePreset[]) {
    await page.evaluate((p) => window.mypet.updateSettings({ performance: { preset: p } }), preset)
    await page.waitForTimeout(2000)
    await page.evaluate(() => window.mypet.appUsage())
    await page.waitForTimeout(8000)
    const u: AppUsage = await page.evaluate(() => window.mypet.appUsage())
    readings[preset] = { cpuPercent: Math.round(u.cpuPercent * 10) / 10, memoryMB: Math.round(u.memoryMB) }
  }
  const text = `Measured on ${process.platform} (${process.env.CI ? 'CI' : 'local'}${process.platform === 'linux' && !process.env.WAYLAND_DISPLAY ? ', virtual display' : ''}): ${JSON.stringify(readings)}`
  console.log(`[performance] ${text}`)
  await testInfo.attach('performance-readings.txt', { body: text, contentType: 'text/plain' })
  for (const r of Object.values(readings)) expect(r.memoryMB).toBeGreaterThan(0)

  // Diagnostic report: shown in full first, no names or paths, saved only where chosen.
  await nav(page, 'Help')
  await page.getByRole('button', { name: 'Make a diagnostic report…' }).click()
  const report = page.getByTestId('diagnostic-report')
  await expect(report).toHaveValue(/Build commit/)
  const content = await report.inputValue()
  for (const s of ['== App', '== Computer', '== Settings', '== Recent log']) expect(content).toContain(s)
  expect(content).toMatch(/Your pets +1\n/)
  expect(content).toMatch(/Pets on the desktop +1\n/)
  expect(content).not.toContain('Biscuit')
  expect(content).not.toContain(dataDir)
  if (shotDir) await page.screenshot({ path: join(shotDir, 'diagnostics.png') })
  const target = join(dataDir, 'report.txt')
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: f })) as typeof dialog.showSaveDialog
  }, target)
  await page.getByRole('button', { name: 'Save report…' }).click()
  await expect(page.getByText('Diagnostic report saved.')).toBeVisible()
  expect(readFileSync(target, 'utf8')).toBe(content)
})
