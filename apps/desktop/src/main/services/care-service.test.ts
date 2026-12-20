import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureConnection, migrate, PetRepository } from '@mypet/database'
import { decay, moodOf, talkLine, FULL_STATS } from '@mypet/desktop-overlay'
import type { CareMode } from '@mypet/shared-types'
import { CareService } from './care-service'

let dir: string
let db: Database.Database
let clock: Date
let mode: CareMode
let asks: string[]
let svc: CareService
const PET = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-care-'))
  db = new Database(join(dir, 'db.sqlite'))
  configureConnection(db)
  migrate(db)
  new PetRepository(db).insert({ id: PET, name: 'Chelsea', species: 'cat', origin: 'user' })
  clock = new Date(2026, 11, 16, 9)
  mode = 'companion'
  asks = []
  svc = new CareService({ db, now: () => clock, mode: () => mode, ask: (_id, text) => asks.push(text) })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const run = (minutes: number, sleeping = false): void => {
  for (let i = 0; i < minutes; i++) {
    clock = new Date(clock.getTime() + 60_000)
    svc.tick([{ petId: PET, sleeping }])
  }
}

describe('pet care', () => {
  it('is off unless chosen', () => {
    mode = 'off'
    expect(svc.get(PET)).toBeNull()
    expect(svc.act(PET, 'feed')).toBeNull()
  })

  it('companion mode: needs drop slowly, never below 40%, and the pet never asks', () => {
    svc.tick([{ petId: PET, sleeping: false }])
    run(60)
    const after1h = svc.get(PET)!.stats
    expect(after1h.hydration).toBeCloseTo(75, 0)
    expect(after1h.fullness).toBeCloseTo(77, 0)
    run(60 * 12)
    const s = svc.get(PET)!.stats
    for (const v of Object.values(s)) expect(v).toBeGreaterThanOrEqual(40)
    expect(asks).toEqual([])
    expect(svc.act(PET, 'water')!.stats.hydration).toBe(80)
  })

  it('care mode: lower floor, the pet asks at most every two hours, and caring helps', () => {
    mode = 'care'
    svc.tick([{ petId: PET, sleeping: false }])
    run(60 * 8)
    expect(svc.get(PET)!.stats.hydration).toBe(10)
    expect(asks.length).toBeGreaterThanOrEqual(1)
    expect(asks.length).toBeLessThanOrEqual(4)
    expect(asks[0]).toContain('thirsty')
    const before = svc.get(PET)!
    const fed = svc.act(PET, 'feed')!
    expect(fed.stats.fullness).toBeGreaterThan(before.stats.fullness)
    // Switching back to Companion lifts everything to its floor.
    mode = 'companion'
    for (const v of Object.values(svc.get(PET)!.stats)) expect(v).toBeGreaterThanOrEqual(40)
  })

  it('only counts time on the desktop, an hour at most at once; sleeping restores energy', () => {
    svc.tick([{ petId: PET, sleeping: false }])
    clock = new Date(clock.getTime() + 3 * 24 * 3600_000)
    svc.tick([{ petId: PET, sleeping: false }])
    expect(svc.get(PET)!.stats.hydration).toBeCloseTo(75, 0)
    // Off the desktop: no change.
    svc.tick([])
    clock = new Date(clock.getTime() + 3600_000)
    svc.tick([{ petId: PET, sleeping: false }])
    expect(svc.get(PET)!.stats.hydration).toBeCloseTo(75, 0)
    const e = svc.get(PET)!.stats.energy
    run(30, true)
    expect(svc.get(PET)!.stats.energy).toBeGreaterThan(e)
  })

  it('mood and talk lines', () => {
    expect(moodOf(FULL_STATS)).toBe('great')
    expect(moodOf(decay({ ...FULL_STATS, happiness: 20, fullness: 20, hydration: 20, energy: 20, affection: 20 }, 0, 'care'))).toBe('low')
    expect(talkLine('great', 'sleepy', () => 0)).toBe("I'm having a lovely day!")
    expect(talkLine(null, 'playful', () => 0.999)).toBe("Let's do something fun!")
  })
})
