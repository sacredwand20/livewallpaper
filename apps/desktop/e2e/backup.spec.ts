import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainPage, shotDir, toneWav } from './helpers'

/**
 * Pet packages and backups through the real app and its dialogs (stubbed to return chosen paths). The pet's
 * file is a generated tone (no recording, no photo), so this runs without the background removal model.
 */
let dataDir: string
let workDir: string
let app: ElectronApplication | null = null

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
  workDir = mkdtempSync(join(tmpdir(), 'mypet-files-'))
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

const userPets = async (page: Page): Promise<string[]> =>
  (await page.evaluate(() => window.mypet.listPets())).filter((p) => p.origin === 'user').map((p) => p.name).sort()

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()

test('export a pet, import it (duplicate noticed), back up everything and restore it after a restart', async () => {
  test.setTimeout(120_000)
  const env = { MYPET_TEST_NO_RELAUNCH: '1' }
  app = await launch(dataDir, env)
  const page = await app.firstWindow()
  const dialogs = (save: string | null, open: string | null) =>
    app!.evaluate(
      ({ dialog }, [s, o]) => {
        dialog.showSaveDialog = (async () => ({ canceled: !s, filePath: s ?? '' })) as typeof dialog.showSaveDialog
        dialog.showOpenDialog = (async () => ({ canceled: !o, filePaths: o ? [o] : [] })) as typeof dialog.showOpenDialog
      },
      [save, open] as const,
    )

  const wav = join(workDir, 'purr.wav')
  toneWav(wav)
  const petId = await page.evaluate(
    async () =>
      (
        await window.mypet.createPet({ name: 'Biscuit', species: 'dog', breed: 'Beagle', sex: null, birthday: null, ageNote: null, personality: 'playful', activityLevel: 4, restingSpot: 'taskbar', notes: null })
      ).id,
  )
  const withSound = await page.evaluate(([id, f]) => window.mypet.importSound(id, f), [petId, wav] as const)
  const soundId = withSound.media[0]!.id
  await page.evaluate(([id, s]) => window.mypet.assignSound(id, 'petted', s), [petId, soundId] as const)

  // Export from the pet's page.
  const pkg = join(workDir, 'Biscuit.mypet')
  await dialogs(pkg, null)
  await nav(page, 'My Pets')
  await page.getByRole('button', { name: 'Open Biscuit' }).click()
  await page.getByRole('button', { name: 'Export Biscuit…' }).click()
  await expect(page.getByText(/Biscuit was exported \(1 files\)/)).toBeVisible()
  expect(existsSync(pkg)).toBe(true)
  expect(existsSync(`${pkg}.part`)).toBe(false)

  // Import it back: the same pet is noticed, nothing changes until the user says to add it separately.
  await dialogs(null, pkg)
  // Through the API first, so that a failure shows the app's own message in the test report.
  const probe = await page.evaluate(() => window.mypet.importPet().then((r) => JSON.stringify(r), (e: Error) => `error: ${e.message}`))
  expect(probe).toContain('"status":"duplicate"')
  await nav(page, 'My Pets')
  await page.getByRole('button', { name: 'Import a pet…' }).click()
  await expect(page.getByRole('dialog', { name: 'Already in your pets?' })).toContainText('Biscuit looks like Biscuit')
  expect(await userPets(page)).toEqual(['Biscuit'])
  await page.getByRole('button', { name: 'Add as a separate pet' }).click()
  await expect(page.getByRole('heading', { name: 'Biscuit (imported)', exact: true })).toBeVisible()
  const pets = await page.evaluate(() => window.mypet.listPets())
  const imported = pets.find((p) => p.name === 'Biscuit (imported)')!
  const detail = await page.evaluate((id) => window.mypet.getPet(id), imported.id)
  expect(detail.profile).toMatchObject({ species: 'dog', breed: 'Beagle', personality: 'playful', activityLevel: 4 })
  expect(detail.media).toHaveLength(1)
  expect(detail.media[0]!.id).not.toBe(soundId)
  expect(detail.behavior.sounds.petted).toBe(detail.media[0]!.id)
  expect(imported.isActive).toBe(false)
  // The original file is untouched by all of this.
  expect(readFileSync(wav).subarray(0, 4).toString()).toBe('RIFF')

  // A file that isn't a pet package is refused with a plain message.
  await dialogs(null, wav)
  await nav(page, 'My Pets')
  await page.getByRole('button', { name: 'Import a pet…' }).click()
  await expect(page.getByText("This file isn't a MyPet archive or is damaged.")).toBeVisible()

  // Back up everything from Settings.
  const backup = join(workDir, 'all.mypetbackup')
  await dialogs(backup, null)
  await nav(page, 'Settings')
  await page.getByRole('button', { name: 'Make a backup…' }).click()
  await expect(page.getByText(/^Backup saved: \d+ files/)).toBeVisible()

  // Changes after the backup...
  await page.evaluate(async () => {
    await window.mypet.createPet({ name: 'Later', species: 'cat', breed: null, sex: null, birthday: null, ageNote: null, personality: 'calm', activityLevel: 3, restingSpot: 'taskbar', notes: null })
  })
  expect(await userPets(page)).toEqual(['Biscuit', 'Biscuit (imported)', 'Later'])

  // ...then restore: the backup is checked and described first; cancelling changes nothing.
  await dialogs(null, backup)
  await page.getByRole('button', { name: 'Restore from a backup…' }).click()
  const confirm = page.getByRole('dialog', { name: 'Restore this backup?' })
  await expect(confirm.getByTestId('restore-details')).toContainText('Pets2')
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toBeHidden()
  await page.getByRole('button', { name: 'Restore from a backup…' }).click()
  if (shotDir) await page.screenshot({ path: join(shotDir, 'restore.png') })
  const closed = app.waitForEvent('close')
  await confirm.getByRole('button', { name: 'Restore and restart' }).click()
  await closed
  app = null

  // The next start uses the backup; what was there before is kept aside.
  app = await launch(dataDir, env)
  const after = await mainPage(app)
  expect(await userPets(after)).toEqual(['Biscuit', 'Biscuit (imported)'])
  const kept = readdirSync(join(dataDir, 'backups')).filter((f) => f.startsWith('before-restore-'))
  expect(kept).toHaveLength(1)
  // The replaced library (with "Later" in it) is kept, with the pet folders it had.
  expect(existsSync(join(dataDir, 'backups', kept[0]!, 'db', 'mypet.db'))).toBe(true)
  expect(readdirSync(join(dataDir, 'backups', kept[0]!, 'pets'))).toHaveLength(2)
  await nav(after, 'Settings')
  await expect(after.getByTestId('restored-note')).toContainText('Your backup was restored.')
  if (shotDir) await after.screenshot({ path: join(shotDir, 'backup-settings.png'), fullPage: true })
})
