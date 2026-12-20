import { test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainPage, shotDir, waitForPetVisible } from './helpers'

const pages = ['Home', 'My Pets', 'Create My Pet', 'Animation Studio', 'Wallpapers', 'Activities', 'AI Companion', 'Settings', 'Help']

test('review: every page in light and dark, wide and narrow', async () => {
  test.skip(!shotDir || !process.env.MYPET_REVIEW)
  test.setTimeout(300_000)
  const dataDir = mkdtempSync(join(tmpdir(), 'mypet-review-'))
  const app = await launch(dataDir)
  const page: Page = await mainPage(app)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  await page.emulateMedia({ colorScheme: null })
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => window.mypet.updateSettings({ appearance: { theme: t } }), theme)
    for (const [w, h, tag] of [[1100, 760, 'wide'], [800, 600, 'narrow']] as const) {
      await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows().find((x) => x.getTitle().startsWith('MyPet Desktop'))?.setContentSize(w, h), [w, h] as const)
      await page.waitForTimeout(400)
      for (const name of pages) {
        if (tag === 'narrow' && theme === 'dark' && !['Home', 'Settings'].includes(name)) continue
        await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
        await page.waitForTimeout(500)
        const main = page.locator('main')
        const full = await main.evaluate((m) => m.scrollHeight)
        await main.evaluate((m) => (m.scrollTop = 0))
        // Full height: stretch the window for the capture, then put it back.
        await app.evaluate(({ BrowserWindow }, [w, hh]) => BrowserWindow.getAllWindows().find((x) => x.getTitle().startsWith('MyPet Desktop'))?.setContentSize(w, hh), [w, Math.min(full + 40, 6000)] as const)
        await page.waitForTimeout(300)
        await page.screenshot({ path: join(shotDir!, `page-${theme}-${tag}-${name.replace(/ /g, '-').toLowerCase()}.png`), fullPage: true })
        await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows().find((x) => x.getTitle().startsWith('MyPet Desktop'))?.setContentSize(w, h), [w, h] as const)
      }
    }
  }
  await app.close()
  rmSync(dataDir, { recursive: true, force: true })
})
