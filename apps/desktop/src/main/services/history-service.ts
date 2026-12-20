import type Database from 'better-sqlite3'
import { HistoryRepository } from '@mypet/database'
import { HistoryQuerySchema, type HistoryEntry, type HistoryKind, type HistoryQuery, type HistoryResult, type HistorySettings, type HistorySummary } from '@mypet/shared-types'

export interface HistoryDeps {
  db: Database.Database
  settings: () => HistorySettings
  now?: () => Date
}

/** Repeats of these within this time add to one entry (petting a pet twenty times is one "petting"). */
const MERGE_MS: Partial<Record<HistoryKind, number>> = { interaction: 10 * 60_000, play: 10 * 60_000 }
const DAY_MS = 24 * 60 * 60_000
const MAX_QUERY_DAYS = 400
const MAX_ENTRIES = 500

/** Local date (YYYY-MM-DD) of an instant. */
export const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Local midnight at the start of a YYYY-MM-DD day. */
export function startOfLocalDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, 0, 0, 0, 0)
}

/** Every local day from `from` to `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  const end = startOfLocalDay(to)
  for (let d = startOfLocalDay(from); d <= end && out.length <= MAX_QUERY_DAYS; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(localDay(d))
  return out
}

/** Totals per local day and overall (counts include merged repeats). */
export function summarize(entries: readonly HistoryEntry[], from: string, to: string): HistorySummary {
  const days = new Map(daysBetween(from, to).map((day) => [day, { day, counts: {} as Partial<Record<HistoryKind, number>>, focusMinutes: 0, restMinutes: 0 }]))
  const totals: Partial<Record<HistoryKind, number>> = {}
  let focusMinutes = 0
  let restMinutes = 0
  for (const e of entries) {
    const d = days.get(localDay(new Date(e.at)))
    if (!d) continue
    d.counts[e.kind] = (d.counts[e.kind] ?? 0) + e.count
    totals[e.kind] = (totals[e.kind] ?? 0) + e.count
    if (e.kind === 'focus') ((d.focusMinutes += e.minutes ?? 0), (focusMinutes += e.minutes ?? 0))
    if (e.kind === 'rest') ((d.restMinutes += e.minutes ?? 0), (restMinutes += e.minutes ?? 0))
  }
  return { from, to, days: [...days.values()], totals, focusMinutes, restMinutes }
}

/**
 * The local activity history. Only things that happen inside MyPet are recorded: caring for and
 * playing with pets, naps while you're away, focus sessions, reminders and tasks marked done (without
 * their text). Nothing is recorded while it's turned off, and old entries are removed.
 */
export class HistoryService {
  private readonly repo: HistoryRepository
  private readonly now: () => Date

  constructor(private readonly deps: HistoryDeps) {
    this.repo = new HistoryRepository(deps.db)
    this.now = deps.now ?? (() => new Date())
  }

  record(kind: HistoryKind, opts: { petId?: string | null; detail?: string | null; minutes?: number | null } = {}): void {
    if (!this.deps.settings().enabled) return
    const minutes = opts.minutes === undefined || opts.minutes === null ? null : Math.max(0, Math.min(1440, Math.round(opts.minutes)))
    const detail = opts.detail ? opts.detail.replace(/[^a-z0-9 -]/gi, '').slice(0, 40) || null : null
    try {
      this.repo.add({ kind, petId: opts.petId ?? null, detail, minutes, at: this.now().toISOString() }, MERGE_MS[kind] ?? 0)
    } catch {
      // A pet deleted a moment ago (foreign key): the event isn't worth an error.
      if (opts.petId) this.repo.add({ kind, petId: null, detail, minutes, at: this.now().toISOString() }, MERGE_MS[kind] ?? 0)
    }
  }

  /** Remove entries older than the retention period. */
  prune(): number {
    const cutoff = new Date(this.now().getTime() - this.deps.settings().retentionDays * DAY_MS)
    return this.repo.pruneBefore(cutoff.toISOString())
  }

  query(input: HistoryQuery): HistoryResult {
    const q = HistoryQuerySchema.parse(input)
    let { from, to } = q
    if (from > to) [from, to] = [to, from]
    const days = daysBetween(from, to)
    if (days.length > MAX_QUERY_DAYS) throw new Error(`Choose at most ${MAX_QUERY_DAYS} days.`)
    const start = startOfLocalDay(from)
    const end = startOfLocalDay(to)
    const endExclusive = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1)
    const all = this.repo.between(start.toISOString(), endExclusive.toISOString(), { kind: q.kind ?? null, petId: q.petId ?? null })
    return { summary: summarize(all, from, to), entries: all.slice(0, MAX_ENTRIES) }
  }

  clear(): number {
    return this.repo.clear()
  }

  count(): number {
    return this.repo.count()
  }
}
