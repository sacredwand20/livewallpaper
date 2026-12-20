import type Database from 'better-sqlite3'
import { CareRepository } from '@mypet/database'
import { ASK_LINES, FULL_STATS, applyCare, decay, moodOf, neededNow, withFloor } from '@mypet/desktop-overlay'
import { NEEDS, type CareAction, type CareMode, type CareStats, type PetCare } from '@mypet/shared-types'

/** In Care mode a pet asks for something at most this often. */
export const ASK_GAP_MS = 2 * 3600_000

export interface CareDeps {
  db: Database.Database
  now?: () => Date
  mode: () => CareMode
  /** The pet says something (Care mode asking for food, water...). */
  ask: (petId: string, text: string) => void
}

/**
 * Optional pet care: needs that change slowly while a pet is on the desktop and go up when you
 * feed, water, play with or pet it. Needs never go below the mode's floor; nothing bad ever happens.
 */
export class CareService {
  private readonly repo: CareRepository
  private readonly now: () => Date
  private lastTick = new Map<string, number>()

  constructor(private readonly deps: CareDeps) {
    this.repo = new CareRepository(deps.db)
    this.now = deps.now ?? (() => new Date())
  }

  private mode(): Exclude<CareMode, 'off'> | null {
    const m = this.deps.mode()
    return m === 'off' ? null : m
  }

  private load(petId: string): { stats: CareStats; lastAskAt: string | null; updatedAt: string } {
    const row = this.repo.get(petId)
    const stats = { ...FULL_STATS }
    for (const n of NEEDS) if (row && typeof row.stats[n] === 'number') stats[n] = row.stats[n]
    return { stats, lastAskAt: row?.lastAskAt ?? null, updatedAt: row?.updatedAt ?? this.now().toISOString() }
  }

  /** A pet's needs, or null when care is off. */
  get(petId: string): PetCare | null {
    const mode = this.mode()
    if (!mode) return null
    const { stats, updatedAt } = this.load(petId)
    const s = withFloor(stats, mode)
    const shown = Object.fromEntries(NEEDS.map((n) => [n, Math.round(s[n])])) as CareStats
    return { petId, stats: shown, mood: moodOf(s), updatedAt }
  }

  /** You fed, watered, played with or petted it. Returns its needs (null when care is off). */
  act(petId: string, action: CareAction): PetCare | null {
    const mode = this.mode()
    if (!mode) return null
    const cur = this.load(petId)
    const next = applyCare(withFloor(cur.stats, mode), action, mode)
    this.repo.set(petId, next, cur.lastAskAt)
    return this.get(petId)
  }

  /**
   * Called every minute or so with the pets on the desktop. Only time on the desktop counts, at
   * most an hour at once. In Care mode a pet that needs something asks, at most every two hours.
   */
  tick(pets: { petId: string; sleeping: boolean }[]): void {
    const mode = this.mode()
    const t = this.now().getTime()
    const onScreen = new Set(pets.map((p) => p.petId))
    for (const id of [...this.lastTick.keys()]) if (!onScreen.has(id)) this.lastTick.delete(id)
    if (!mode) {
      this.lastTick.clear()
      return
    }
    for (const { petId, sleeping } of pets) {
      const prev = this.lastTick.get(petId)
      this.lastTick.set(petId, t)
      if (prev === undefined) continue
      const cur = this.load(petId)
      const next = decay(withFloor(cur.stats, mode), (t - prev) / 60_000, mode, sleeping)
      let lastAskAt = cur.lastAskAt
      const need = mode === 'care' ? neededNow(next) : null
      if (need && (lastAskAt === null || t - Date.parse(lastAskAt) >= ASK_GAP_MS)) {
        lastAskAt = new Date(t).toISOString()
        this.deps.ask(petId, ASK_LINES[need])
      }
      this.repo.set(petId, next, lastAskAt)
    }
  }
}
