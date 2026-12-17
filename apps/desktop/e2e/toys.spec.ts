import { expect, test, type ElectronApplication } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWalkingPet, launch, mainPage, petPage, petWindow, shotDir, waitForPetVisible } from './helpers'

/**
 * Toys from the pet's real right-click menu: the menu Electron would pop up is captured in the main
 * process and its items clicked there. The walking pet is made from SYNTHETIC frames.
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

interface MenuEntry {
  label: string
  enabled: boolean
  checked: boolean
  submenu?: MenuEntry[]
}

/** Open the pet's right-click menu (as the pet window asks for it) and return what it shows. */
async function openPetMenu(a: ElectronApplication): Promise<MenuEntry[]> {
  await a.evaluate(({ Menu }) => {
    const g = globalThis as unknown as { __menu?: Electron.Menu }
    delete g.__menu
    Menu.prototype.popup = function (this: Electron.Menu) {
      g.__menu = this
    }
  })
  await (await petPage(a)).evaluate(() => (window as unknown as { petHost: { contextMenu(): void } }).petHost.contextMenu())
  await expect.poll(() => a.evaluate(() => !!(globalThis as unknown as { __menu?: unknown }).__menu)).toBe(true)
  return a.evaluate(() => {
    const walk = (items: Electron.MenuItem[]): MenuEntry[] =>
      items.map((i) => ({ label: i.label, enabled: i.enabled, checked: i.checked, ...(i.submenu ? { submenu: walk(i.submenu.items) } : {}) }))
    return walk((globalThis as unknown as { __menu: Electron.Menu }).__menu.items)
  })
}

async function clickPetMenu(a: ElectronApplication, path: string[]): Promise<void> {
  await openPetMenu(a)
  await a.evaluate((_e, p) => {
    let items = (globalThis as unknown as { __menu: Electron.Menu }).__menu.items
    let item: Electron.MenuItem | undefined
    for (const label of p) {
      item = items.find((i) => i.label === label)
      if (!item) throw new Error(`No menu item ${label}`)
      items = item.submenu?.items ?? []
    }
    item!.click()
  }, path)
}

async function toyWindows(a: ElectronApplication) {
  return a.evaluate(({ BrowserWindow, screen }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed() && w.webContents.getURL().includes('/toy/index.html'))
      .map((w) => ({ kind: w.webContents.getURL().split('#')[1], bounds: w.getBounds(), visible: w.isVisible(), focusable: w.isFocusable(), workArea: screen.getDisplayMatching(w.getBounds()).workArea })),
  )
}

test('toys from the pet menu: the pet runs to the ball with its own animation, one toy at a time, put away by focus time', async () => {
  test.skip(!process.env.MYPET_PYTHON && process.platform !== 'win32', 'Needs the processing worker (set MYPET_PYTHON).')
  app = await launch(dataDir, process.env.MYPET_PYTHON ? { MYPET_PYTHON: process.env.MYPET_PYTHON } : {})
  const page = await mainPage(app)
  // Pets don't do things on their own here: anything the pet does comes from the toy.
  await page.evaluate(() => window.mypet.updateSettings({ activity: { autonomous: false, sleepWhenAway: false } }))
  const { petId } = await createWalkingPet(page, 'Dot')
  await page.evaluate((id) => window.mypet.setPetActive(id, true), petId)
  const start = await waitForPetVisible(app)

  const menu = await openPetMenu(app)
  const toys = menu.find((m) => m.label === 'Play with a toy')!.submenu!
  expect(toys.map((t) => t.label)).toEqual(expect.arrayContaining(['Laser pointer', 'Ball', 'Feather toy', 'Toy mouse', 'Butterfly', 'Put the toy away']))
  expect(toys.find((t) => t.label === 'Put the toy away')!.enabled).toBe(false)

  await clickPetMenu(app, ['Play with a toy', 'Ball'])
  await expect.poll(async () => (await toyWindows(app!)).filter((t) => t.visible).length, { timeout: 10_000 }).toBe(1)
  const [ball] = await toyWindows(app)
  expect(ball!.kind).toBe('ball')
  // Never takes focus; inside the pet's display; on the pet's floor.
  expect(ball!.focusable).toBe(false)
  expect(ball!.bounds.x).toBeGreaterThanOrEqual(ball!.workArea.x)
  expect(ball!.bounds.x + ball!.bounds.width).toBeLessThanOrEqual(ball!.workArea.x + ball!.workArea.width)
  expect(ball!.bounds.y + ball!.bounds.height).toBeLessThanOrEqual(start.bounds.y + start.bounds.height)

  // The pet goes to it with its own walking animation, then the ball is batted and rolls.
  const pet = await petPage(app)
  await expect(pet.locator('body')).toHaveAttribute('data-moving', 'true', { timeout: 10_000 })
  await expect.poll(async () => Math.abs(((await petWindow(app!))!.bounds.x) - start.bounds.x), { timeout: 15_000 }).toBeGreaterThan(40)
  await expect.poll(async () => Math.abs(((await toyWindows(app!))[0]?.bounds.x ?? ball!.bounds.x) - ball!.bounds.x), { timeout: 30_000 }).toBeGreaterThan(30)
  if (shotDir) await pet.screenshot({ path: join(shotDir, 'toy-pet.png') })

  // A second toy replaces the first: still one toy window.
  await clickPetMenu(app, ['Play with a toy', 'Laser pointer'])
  await expect.poll(async () => (await toyWindows(app!)).map((t) => t.kind).join(','), { timeout: 10_000 }).toBe('laser')
  expect((await openPetMenu(app)).find((m) => m.label === 'Play with a toy')!.submenu!.find((t) => t.label === 'Laser pointer')!.checked).toBe(true)

  // Focus time puts it away, and the menu says why.
  await page.evaluate(() => window.mypet.pomodoro('start-focus'))
  await expect.poll(async () => (await toyWindows(app!)).length, { timeout: 10_000 }).toBe(0)
  const blocked = (await openPetMenu(app)).find((m) => m.label === 'Play with a toy')!.submenu!
  expect(blocked[0]!.label).toBe('Focus time is on: toys are put away')
  expect(blocked.find((t) => t.label === 'Ball')!.enabled).toBe(false)
  await page.evaluate(() => window.mypet.pomodoro('stop'))

  // Put away from the menu.
  await clickPetMenu(app, ['Play with a toy', 'Feather toy'])
  await expect.poll(async () => (await toyWindows(app!)).length, { timeout: 10_000 }).toBe(1)
  await clickPetMenu(app, ['Play with a toy', 'Put the toy away'])
  await expect.poll(async () => (await toyWindows(app!)).length, { timeout: 10_000 }).toBe(0)

  // Evidence: each toy as the app draws it (its own window, transparent background).
  if (shotDir) {
    for (const [label, kind] of [['Laser pointer', 'laser'], ['Ball', 'ball'], ['Feather toy', 'feather'], ['Toy mouse', 'mouse'], ['Butterfly', 'butterfly']] as const) {
      await clickPetMenu(app, ['Play with a toy', label])
      await expect.poll(() => app!.windows().some((w) => w.url().endsWith(`/toy/index.html#${kind}`)), { timeout: 10_000 }).toBe(true)
      const toy = app.windows().find((w) => w.url().endsWith(`/toy/index.html#${kind}`))!
      await toy.waitForTimeout(400)
      await toy.screenshot({ path: join(shotDir, `toy-${kind}.png`), omitBackground: true })
    }
    await clickPetMenu(app, ['Play with a toy', 'Put the toy away'])
  }
})
