import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainPage, petWindow, shotDir, waitForPetVisible } from './helpers'

/**
 * Activities: the focus timer, reminders and tasks, and the speech bubble that the pet on the
 * desktop shows (and that can be answered in the bubble itself).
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

async function bubblePage(app: ElectronApplication): Promise<Page> {
  const find = (): Page | undefined => app.windows().find((p) => p.url().includes('/bubble/index.html'))
  await expect.poll(() => !!find(), { timeout: 15_000 }).toBe(true)
  return find() as Page
}

/** Where the bubble window is, and whether it's showing. */
function bubbleWindow(app: ElectronApplication) {
  return app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'MyPet message')
    return w ? { visible: w.isVisible(), bounds: w.getBounds(), focused: w.isFocused() } : null
  })
}

test('reminders, tasks and the focus timer: the pet says it in a speech bubble, answered there or in the app', async () => {
  app = await launch(dataDir)
  const page = await mainPage(app)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)

  await page.getByRole('button', { name: 'Activities' }).click()
  await expect(page.getByRole('heading', { name: 'Activities', level: 1 })).toBeVisible()
  // The usual reminders are there, switched off.
  const reminders = page.getByRole('list', { name: 'Reminders' })
  for (const name of ['Take a break', 'Drink some water', 'Stretch', 'Bedtime']) await expect(reminders.getByRole('switch', { name })).not.toBeChecked()

  // A test message appears in a bubble above the pet, without taking the keyboard.
  await page.getByRole('button', { name: 'Show a test message' }).click()
  const bubble = await bubblePage(app)
  await expect(bubble.locator('#bubble')).toBeVisible()
  await expect(bubble.locator('#title')).toHaveText('Hello!')
  await expect(bubble.locator('#who')).toHaveText('Chelsea (sample) says')
  await expect.poll(async () => (await bubbleWindow(app!))?.visible).toBe(true)
  const pet = (await petWindow(app))!
  const b = (await bubbleWindow(app))!
  expect(b.focused).toBe(false)
  expect(b.bounds.y + b.bounds.height).toBeLessThanOrEqual(pet.bounds.y + 40)
  expect(Math.abs(b.bounds.x + b.bounds.width / 2 - (pet.bounds.x + pet.bounds.width / 2))).toBeLessThan(pet.bounds.width / 2 + 160)
  if (shotDir) await bubble.screenshot({ path: join(shotDir, 'bubble.png') })
  await expect(page.getByRole('list', { name: 'Waiting messages' })).toContainText("This is how I'll remind you of things.")
  await bubble.getByRole('button', { name: 'Dismiss' }).first().click()
  await expect.poll(async () => (await bubbleWindow(app!))?.visible).toBe(false)
  await expect(page.getByText('Nothing waiting.')).toBeVisible()

  // A task due in a few seconds: the pet says so; "Done" in the bubble finishes the task.
  const due = await page.evaluate(() => window.mypet.createTask({ title: 'Feed the real cat', dueAt: new Date(Date.now() + 2000).toISOString() }))
  await expect(page.getByRole('list', { name: 'Tasks' })).toContainText('Feed the real cat')
  await expect(bubble.locator('#title')).toHaveText('Task due', { timeout: 15_000 })
  await expect(bubble.locator('#text')).toHaveText('Feed the real cat')
  await bubble.getByRole('button', { name: 'Done' }).click()
  // Finished tasks move under "Finished".
  await page.getByText('Finished (1)').click()
  await expect(page.getByRole('list', { name: 'Finished tasks' }).getByRole('checkbox', { name: 'Feed the real cat: done' })).toBeChecked()
  expect((await page.evaluate(() => window.mypet.activitiesStatus())).tasks.find((t) => t.id === due.id)?.done).toBe(true)

  // A task added in the page, with no due time.
  await page.getByLabel('New task').fill('Book the vet')
  await page.getByRole('button', { name: 'Add task' }).click()
  await expect(page.getByRole('checkbox', { name: 'Book the vet: done' })).not.toBeChecked()

  // Your own reminder, then edit and delete it.
  await page.getByRole('button', { name: 'Add reminder' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a reminder' })
  await dialog.getByLabel('What your pet says').fill('Water the plants')
  await dialog.getByLabel('Time').fill('18:30')
  await dialog.getByRole('button', { name: 'Sat' }).click()
  await dialog.getByRole('button', { name: 'Sun' }).click()
  await dialog.getByRole('button', { name: 'Add reminder' }).click()
  await expect(reminders.getByRole('switch', { name: 'Water the plants' })).toBeChecked()
  await expect(reminders).toContainText('At 18:30, on weekdays')
  await reminders.getByRole('button', { name: 'Delete Water the plants' }).click()
  await page.getByRole('dialog', { name: 'Delete this reminder?' }).getByRole('button', { name: 'Delete reminder' }).click()
  await expect(reminders.getByRole('switch', { name: 'Water the plants' })).toHaveCount(0)

  // Focus timer: start, pause, resume, stop; focus mode is on while it runs.
  await page.getByRole('button', { name: 'Start focus' }).click()
  await expect(page.getByTestId('pomodoro-phase')).toHaveText('Focus')
  await expect(page.getByRole('switch', { name: 'Focus mode' })).toBeChecked()
  await expect(page.getByTestId('pomodoro-time')).toHaveText(/^2[45]:\d\d$/)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByTestId('pomodoro-phase')).toHaveText('Focus (paused)')
  await page.getByRole('button', { name: 'Resume' }).click()
  // Finishing early from the page counts the session; the break is started from the page too
  // (the timer's own end, which announces it in a bubble, is covered by the unit tests).
  await page.getByRole('button', { name: 'Finish now' }).click()
  await expect(page.getByTestId('pomodoro-phase')).toHaveText('Not running')
  await expect(page.getByText('Sessions today: 1')).toBeVisible()
  await expect.poll(async () => (await bubbleWindow(app!))?.visible).toBe(false)
  await page.getByRole('button', { name: 'Start a break' }).click()
  await expect(page.getByTestId('pomodoro-phase')).toHaveText('Short break')
  await expect(page.getByRole('switch', { name: 'Focus mode' })).not.toBeChecked()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByTestId('pomodoro-phase')).toHaveText('Not running')
  if (shotDir) await page.screenshot({ path: join(shotDir, 'activities.png'), fullPage: true })

  // Everything is kept after a restart.
  await app.close()
  app = await launch(dataDir)
  const again = await mainPage(app)
  const s = await again.evaluate(() => window.mypet.activitiesStatus())
  expect(s.tasks.map((t) => [t.title, t.done])).toEqual([
    ['Book the vet', false],
    ['Feed the real cat', true],
  ])
  expect(s.reminders).toHaveLength(4)
  expect(s.pomodoro).toMatchObject({ phase: 'idle', doneToday: 1 })
})

test('optional pet care: off by default; Companion mode shows needs, and feeding makes the pet react', async () => {
  app = await launch(dataDir)
  const page = await mainPage(app)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const pets = await page.evaluate(() => window.mypet.listPets())
  const sample = pets.find((p) => p.origin === 'builtin')!
  expect(await page.evaluate((id) => window.mypet.getCare(id), sample.id)).toBeNull()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('radio', { name: 'Companion mode' }).click()
  await expect(page.getByTestId('care-mode-hint')).toContainText('never below 40%')

  await page.getByRole('button', { name: 'My Pets' }).click()
  await page.getByRole('button', { name: `Open ${sample.name}` }).click()
  await expect(page.getByRole('heading', { name: `Care for ${sample.name}` })).toBeVisible()
  await expect(page.getByTestId('care-mood')).toHaveText('Feeling great')
  const before = Number(await page.getByTestId('need-fullness').getAttribute('data-value'))
  await page.getByRole('button', { name: 'Feed', exact: true }).click()
  await expect.poll(async () => Number(await page.getByTestId('need-fullness').getAttribute('data-value'))).toBeGreaterThan(before)
  // The sample pet has no eating artwork, so it shows hearts instead (never another animal's animation).
  const pet = app.windows().find((p) => p.url().includes('/pet/index.html'))!
  await expect(pet.locator('.heart').first()).toBeAttached({ timeout: 5000 })

  // Turning care off hides the needs again; nothing is lost.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('radio', { name: 'Off' }).click()
  expect(await page.evaluate((id) => window.mypet.getCare(id), sample.id)).toBeNull()
})

test('activity history: care and a finished task are counted, filtered, turned off and cleared', async () => {
  app = await launch(dataDir)
  const page = await mainPage(app)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const petId = await page.evaluate(async () => (await window.mypet.listPets())[0]!.id)
  await page.evaluate(async (id) => {
    await window.mypet.careFor(id, 'feed')
    await window.mypet.careFor(id, 'water')
    await window.mypet.careFor(id, 'pet')
    await window.mypet.careFor(id, 'pet')
    const t = await window.mypet.createTask({ title: 'Private task text' })
    await window.mypet.updateTask(t.id, { done: true })
  }, petId)

  await page.getByRole('button', { name: 'Activities' }).click()
  const totals = page.getByTestId('history-totals')
  await expect(totals).toContainText('Meals')
  await expect(totals).toContainText('Tasks')
  await page.getByText(/Latest entries/).click()
  const entries = page.getByRole('list', { name: 'History entries' })
  await expect(entries).toContainText('had a meal')
  await expect(entries).toContainText('(2 times)') // two pats a moment apart make one entry
  // Task texts aren't copied into the history.
  await expect(entries).not.toContainText('Private task text')

  await page.getByLabel('Show', { exact: true }).selectOption('fed')
  await expect(entries.getByRole('listitem')).toHaveCount(1)
  await page.getByLabel('Show', { exact: true }).selectOption('')
  if (shotDir) {
    await page.getByRole('switch', { name: 'Keep an activity history' }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(shotDir, 'activity-history.png') })
  }

  // Off: nothing more is recorded.
  await page.getByRole('switch', { name: 'Keep an activity history' }).click()
  await expect.poll(() => page.evaluate(async () => (await window.mypet.getSettings()).history.enabled)).toBe(false)
  const before = await page.evaluate(async () => (await window.mypet.historyQuery({ from: '2000-01-01', to: '2100-01-01' })).entries.length).catch(() => -1)
  await page.evaluate((id) => window.mypet.careFor(id, 'feed'), petId)
  const after = await page.evaluate(async () => {
    const d = new Date()
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return (await window.mypet.historyQuery({ from: day, to: day })).summary.totals.fed ?? 0
  })
  expect(after).toBe(1)
  expect(before).not.toBe(0)

  await page.getByRole('button', { name: 'Clear history' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Clear history' }).click()
  await expect(page.getByText(/entries removed/)).toBeVisible()
  await expect(totals).toContainText('Nothing recorded for these dates')
})
