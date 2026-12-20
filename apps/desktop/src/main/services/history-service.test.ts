import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureConnection, migrate, PetRepository } from '@mypet/database'
import type { HistorySettings } from '@mypet/shared-types'
import { HistoryService, daysBetween, localDay } from './history-service'

let dir: string
let db: Database.Database
let clock: Date
let settings: HistorySettings
let svc: HistoryService
const PET = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-history-'))
  db = new Database(join(dir, 'db.sqlite'))
  configureConnection(db)
  migrate(db)
  new PetRepository(db).insert({ id: PET, name: 'Chelsea', species: 'cat', origin: 'user' })
  clock = new Date(2026, 11, 14, 9, 0)
  settings = { enabled: true, retentionDays: 90 }
  svc = new HistoryService({ db, settings: () => settings, now: () => clock })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

const at = (day: number, hour: number, minute = 0): void => {
  clock = new Date(2026, 11, day, hour, minute)
}

describe('activity history', () => {
  it('records care, play, naps, focus, reminders and tasks, merging repeated petting, and sums each local day', () => {
    at(14, 9)
    svc.record('interaction', { petId: PET, detail: 'petted' })
    at(14, 9, 3)
    svc.record('interaction', { petId: PET, detail: 'petted' })
    at(14, 9, 30) // more than 10 minutes later: a new entry
    svc.record('interaction', { petId: PET, detail: 'petted' })
    svc.record('fed', { petId: PET })
    svc.record('play', { petId: PET, detail: 'ball' })
    svc.record('focus', { minutes: 25 })
    at(15, 23, 30)
    svc.record('rest', { petId: PET, minutes: 40 })
    svc.record('focus', { minutes: 15 })
    svc.record('reminder', { detail: 'water' })
    svc.record('task')
    const r = svc.query({ from: '2026-12-14', to: '2026-12-16' })
    expect(r.summary.days.map((d) => d.day)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16'])
    expect(r.summary.days[0]!.counts).toEqual({ interaction: 3, fed: 1, play: 1, focus: 1 })
    expect(r.summary.days[1]).toMatchObject({ focusMinutes: 15, restMinutes: 40, counts: { rest: 1, focus: 1, reminder: 1, task: 1 } })
    expect(r.summary.totals.interaction).toBe(3)
    expect(r.summary.focusMinutes).toBe(40)
    // Two petting entries (one with a count of 2), newest first, with the pet's name.
    const pets = r.entries.filter((e) => e.kind === 'interaction')
    expect(pets.map((e) => e.count)).toEqual([1, 2])
    expect(pets[0]!.petName).toBe('Chelsea')
    expect(r.entries[0]!.kind).toBe('task')
  })

  it('filters by day range, kind and pet; never stores free text', () => {
    at(10, 12)
    svc.record('fed', { petId: PET })
    at(14, 12)
    svc.record('fed', { petId: PET })
    svc.record('task', { detail: 'Call the vet about <Chelsea>!' })
    expect(svc.query({ from: '2026-12-14', to: '2026-12-14' }).entries).toHaveLength(2)
    expect(svc.query({ from: '2026-12-01', to: '2026-12-31', kind: 'fed' }).entries).toHaveLength(2)
    expect(svc.query({ from: '2026-12-01', to: '2026-12-31', petId: PET }).entries).toHaveLength(2)
    // Details are short words only: punctuation is stripped and it's cut to 40 characters.
    const task = svc.query({ from: '2026-12-14', to: '2026-12-14', kind: 'task' }).entries[0]!
    expect(task.detail!.length).toBeLessThanOrEqual(40)
    expect(task.detail).not.toMatch(/[<>!]/)
    expect(() => svc.query({ from: '2026-12-14', to: 'tomorrow' })).toThrow()
  })

  it('nothing is recorded while turned off; old entries are removed; clearing removes everything', () => {
    settings = { enabled: false, retentionDays: 7 }
    svc.record('fed', { petId: PET })
    expect(svc.count()).toBe(0)
    settings = { enabled: true, retentionDays: 7 }
    at(1, 12)
    svc.record('fed', { petId: PET })
    at(14, 12)
    svc.record('water', { petId: PET })
    expect(svc.prune()).toBe(1)
    expect(svc.count()).toBe(1)
    expect(svc.clear()).toBe(1)
    expect(svc.count()).toBe(0)
  })

  it('keeps entries of a deleted pet without its name', () => {
    svc.record('fed', { petId: PET })
    db.prepare('DELETE FROM pets WHERE id = ?').run(PET)
    const e = svc.query({ from: localDay(clock), to: localDay(clock) }).entries[0]!
    expect(e).toMatchObject({ kind: 'fed', petId: null, petName: null })
  })

  it('local days across a month end', () => {
    expect(daysBetween('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'])
  })
})
