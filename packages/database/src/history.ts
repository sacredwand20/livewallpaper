import type BetterSqlite3 from 'better-sqlite3'
import type { HistoryEntry, HistoryKind } from '@mypet/shared-types'

type DB = BetterSqlite3.Database

interface Row {
  id: number
  kind: HistoryKind
  pet_id: string | null
  pet_name: string | null
  detail: string | null
  minutes: number | null
  count: number
  at: string
}

const toEntry = (r: Row): HistoryEntry => ({ id: r.id, kind: r.kind, petId: r.pet_id, petName: r.pet_name, detail: r.detail, minutes: r.minutes, count: r.count, at: r.at })

/** The activity history table. Times are ISO instants; grouping by local day happens in the service. */
export class HistoryRepository {
  constructor(private readonly db: DB) {}

  /**
   * Add an event. The same kind for the same pet with the same detail within `mergeMs` (for example
   * petting the pet again and again) adds to the latest entry's count instead of a new row.
   */
  add(e: { kind: HistoryKind; petId: string | null; detail: string | null; minutes: number | null; at: string }, mergeMs = 0): void {
    if (mergeMs > 0 && e.minutes === null) {
      const since = new Date(Date.parse(e.at) - mergeMs).toISOString()
      const last = this.db
        .prepare(
          `SELECT id FROM activity_log WHERE kind = ? AND pet_id IS ? AND detail IS ? AND minutes IS NULL AND at >= ? ORDER BY at DESC, id DESC LIMIT 1`,
        )
        .get(e.kind, e.petId, e.detail, since) as { id: number } | undefined
      if (last) {
        this.db.prepare('UPDATE activity_log SET count = count + 1, at = ? WHERE id = ?').run(e.at, last.id)
        return
      }
    }
    this.db.prepare('INSERT INTO activity_log (kind, pet_id, detail, minutes, count, at) VALUES (?, ?, ?, ?, 1, ?)').run(e.kind, e.petId, e.detail, e.minutes, e.at)
  }

  /** Entries from `from` (inclusive) to `to` (exclusive), newest first. */
  between(from: string, to: string, filter: { kind?: HistoryKind | null; petId?: string | null } = {}, limit = 100_000): HistoryEntry[] {
    const where = ['l.at >= ?', 'l.at < ?']
    const args: unknown[] = [from, to]
    if (filter.kind) (where.push('l.kind = ?'), args.push(filter.kind))
    if (filter.petId) (where.push('l.pet_id = ?'), args.push(filter.petId))
    const rows = this.db
      .prepare(`SELECT l.*, p.name AS pet_name FROM activity_log l LEFT JOIN pets p ON p.id = l.pet_id WHERE ${where.join(' AND ')} ORDER BY l.at DESC, l.id DESC LIMIT ?`)
      .all(...args, limit) as Row[]
    return rows.map(toEntry)
  }

  /** Remove entries older than this instant. Returns how many were removed. */
  pruneBefore(at: string): number {
    return this.db.prepare('DELETE FROM activity_log WHERE at < ?').run(at).changes
  }

  clear(): number {
    return this.db.prepare('DELETE FROM activity_log').run().changes
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM activity_log').get() as { n: number }).n
  }
}
