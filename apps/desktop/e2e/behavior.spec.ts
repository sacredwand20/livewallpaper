import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, mainPage, petPage, petWindow, waitForPetVisible } from './helpers'

/**
 * Desktop behaviour: petting reactions, walking that really moves the pet's window, settings that
 * change what the engine does. The walking pet is made from SYNTHETIC frames drawn in the test.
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

async function strokePet(pet: Page): Promise<void> {
  const size = await pet.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
  const y = size.h * 0.65
  const cx = size.w / 2
  await pet.mouse.move(cx, y)
  for (let i = 0; i < 6; i++) {
    await pet.mouse.move(cx + 25, y, { steps: 3 })
    await pet.mouse.move(cx - 25, y, { steps: 3 })
  }
}

test('petting the sample pet shows hearts; reactions can be turned off; activity settings persist', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const pet = await petPage(app)
  await expect(pet.locator('body')).toHaveAttribute('data-renderer', /^(pixi|dom)$/)

  await strokePet(pet)
  await expect(pet.locator('body')).toHaveAttribute('data-effect', 'hearts')
  await expect(pet.locator('body')).toHaveAttribute('data-behavior', 'petted')
  // Home shows what each pet on the desktop is doing.
  await expect(page.getByTestId('pet-activity')).toHaveText(/^Now: (Being petted|Idle \/ standing)$/)
  // The hearts float away and the window is fully transparent again.
  await expect(pet.locator('.heart')).toHaveCount(0, { timeout: 5000 })

  // With reactions off, petting does nothing.
  const petId = await page.evaluate(async () => (await window.mypet.listPets())[0]!.id)
  await page.evaluate((id) => window.mypet.updatePetBehavior(id, { reactToMouse: false }), petId)
  await pet.mouse.move(0, 0)
  await pet.evaluate(() => delete document.body.dataset.effect)
  await strokePet(pet)
  await pet.waitForTimeout(800)
  await expect(pet.locator('.heart')).toHaveCount(0)
  expect(await pet.evaluate(() => document.body.dataset.effect)).toBeUndefined()

  // Pet activity settings are saved and shown after a restart.
  await page.getByRole('button', { name: 'Settings' }).first().click()
  await page.getByRole('switch', { name: 'Pets do things on their own' }).click()
  await expect(page.getByRole('switch', { name: 'Pets do things on their own' })).toHaveAttribute('aria-checked', 'false')
  await app.close()
  app = await launch(dataDir)
  const again = await mainPage(app)
  expect((await again.evaluate(() => window.mypet.getSettings())).activity.autonomous).toBe(false)
})

/** A short generated tone as a WAV file (no recording). */
function toneWav(file: string): void {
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

test('a pet plays its own sound when petted; muting it and deleting the sound silence it', async () => {
  app = await launch(dataDir)
  const page = await app.firstWindow()
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)
  const pet = await petPage(app)
  const petId = await page.evaluate(async () => (await window.mypet.listPets())[0]!.id)
  const wav = join(dataDir, 'purr.wav')
  toneWav(wav)
  const before = readFileSync(wav)

  const detail = await page.evaluate(([id, path]) => window.mypet.importSound(id, path), [petId, wav] as const)
  const sound = detail.media.find((m) => m.kind === 'sound')!
  expect(sound.originalName).toBe('purr.wav')
  // The same file twice is refused; a file that only pretends to be a sound is refused.
  await expect(page.evaluate(([id, path]) => window.mypet.importSound(id, path), [petId, wav] as const)).rejects.toThrow(/already one of this pet's sounds/)
  const fake = join(dataDir, 'fake.mp3')
  writeFileSync(fake, 'MZ not a sound')
  await expect(page.evaluate(([id, path]) => window.mypet.importSound(id, path), [petId, fake] as const)).rejects.toThrow(/isn't a sound MyPet can play/)
  await page.evaluate(([id, m]) => window.mypet.assignSound(id, 'petted', m), [petId, sound.id] as const)

  await strokePet(pet)
  await expect(pet.locator('body')).toHaveAttribute('data-sound', /\.wav$/)
  expect(readFileSync(wav).equals(before)).toBe(true)

  // Muted pet: no sound.
  await page.evaluate((id) => window.mypet.updatePetBehavior(id, { muted: true }), petId)
  await pet.evaluate(() => delete document.body.dataset.sound)
  await pet.mouse.move(0, 0)
  await pet.waitForTimeout(3200)
  await strokePet(pet)
  await expect(pet.locator('body')).toHaveAttribute('data-behavior', 'petted')
  await pet.waitForTimeout(500)
  expect(await pet.evaluate(() => document.body.dataset.sound)).toBeUndefined()

  // Deleting the sound stops using it (and keeps the user's file).
  await page.evaluate((id) => window.mypet.updatePetBehavior(id, { muted: false }), petId)
  await page.evaluate((m) => window.mypet.deleteMedia(m), sound.id)
  const after = await page.evaluate((id) => window.mypet.getPet(id), petId)
  expect(after.behavior.sounds).toEqual({})
  expect(after.media.filter((m) => m.kind === 'sound')).toHaveLength(0)
  expect(existsSync(wav)).toBe(true)
})

test('a pet with its own walking animation walks across the screen and remembers where it stopped', async () => {
  test.skip(!process.env.MYPET_PYTHON && process.platform !== 'win32', 'Needs the processing worker (set MYPET_PYTHON).')
  app = await launch(dataDir, process.env.MYPET_PYTHON ? { MYPET_PYTHON: process.env.MYPET_PYTHON } : {})
  const page = await mainPage(app)
  await page.evaluate(() => window.mypet.updateSettings({ activity: { autonomous: false, sleepWhenAway: false } }))
  const petId = await page.evaluate(async () => {
    const p = await window.mypet.createPet({
      name: 'Dot',
      species: 'other',
      breed: null,
      sex: null,
      birthday: null,
      ageNote: null,
      personality: 'playful',
      activityLevel: 5,
      restingSpot: 'taskbar',
      notes: null,
    })
    return p.id
  })
  // Eight synthetic frames: a brown blob whose "legs" move (clearly not a real animal).
  const animId = await page.evaluate(async (id) => {
    const frames: Uint8Array<ArrayBuffer>[] = []
    for (let i = 0; i < 8; i++) {
      const c = new OffscreenCanvas(160, 120)
      const g = c.getContext('2d') as OffscreenCanvasRenderingContext2D
      g.fillStyle = '#8a5a3c'
      g.beginPath()
      g.ellipse(80, 60, 60, 35, 0, 0, Math.PI * 2)
      g.fill()
      const k = Math.sin((i / 8) * Math.PI * 2) * 12
      g.fillRect(45 + k, 80, 12, 40)
      g.fillRect(105 - k, 80, 12, 40)
      frames.push(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()))
    }
    return window.mypet.importAnimationFrames(id, { name: 'Walk test', fps: 8, frames, originName: 'synthetic' })
  }, petId)
  await expect.poll(async () => (await page.evaluate((id) => window.mypet.getPet(id), petId)).animations[0]?.status, { timeout: 120_000 }).toBe('ready')
  await page.evaluate(([pid, a]) => window.mypet.updateAnimation(a, { approved: true }).then(() => window.mypet.assignBehavior(pid, 'walk', { kind: 'animation', id: a })), [petId, animId] as const)
  const detail = await page.evaluate((id) => window.mypet.getPet(id), petId)
  expect(detail.abilities).toContain('walk')
  expect(detail.movement).toBe('walks')

  await page.evaluate((id) => window.mypet.setPetActive(id, true), petId)
  const before = await waitForPetVisible(app)
  const pet = await petPage(app)
  await expect(pet.locator('body')).toHaveAttribute('data-asset', `anim:${animId}`)

  await page.evaluate((id) => window.mypet.previewBehavior(id, 'walk'), petId)
  await expect(pet.locator('body')).toHaveAttribute('data-moving', 'true')
  await expect(pet.locator('body')).toHaveAttribute('data-behavior', 'walk')
  await expect.poll(async () => Math.abs(((await petWindow(app!))?.bounds.x ?? before.bounds.x) - before.bounds.x), { timeout: 10_000 }).toBeGreaterThan(20)
  await expect(pet.locator('body')).toHaveAttribute('data-moving', 'false', { timeout: 40_000 })
  const after = (await petWindow(app))!
  // It stayed on its display, at the same height, and the new spot was saved.
  expect(after.bounds.y).toBe(before.bounds.y)
  expect(after.bounds.x).toBeGreaterThanOrEqual(after.workArea.x)
  expect(after.bounds.x + after.bounds.width).toBeLessThanOrEqual(after.workArea.x + after.workArea.width)
  const saved = await page.evaluate((id) => window.mypet.getPlacement(id), petId)
  const expectedNorm = (after.bounds.x + after.bounds.width / 2 - after.workArea.x) / after.workArea.width
  expect(Math.abs(saved.xNorm - expectedNorm)).toBeLessThan(0.01)

  // "Walk around on its own" off: it can still be asked, but won't wander by itself.
  await page.evaluate(() => window.mypet.updateSettings({ activity: { autonomous: true } }))
  await page.evaluate((id) => window.mypet.updatePetBehavior(id, { roam: false }), petId)
  expect((await page.evaluate((id) => window.mypet.getPet(id), petId)).movement).toBe('stays')
})
