import type BetterSqlite3 from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { ReminderScheduleSchema, type Reminder, type ReminderKind, type ReminderSchedule, type TaskItem } from '@mypet/shared-types'

type DB = BetterSqlite3.Database

const now = (): string => new Date().toISOString()

interface ReminderRaw {
  id: string
  kind: ReminderKind
  text: string
  schedule_json: string
  enabled: number
  pet_id: string | null
  last_shown_at: string | null
  snoozed_until: string | null
  created_at: string
  updated_at: string
}

function parseSchedule(json: string): ReminderSchedule {
  try {
    const r = ReminderScheduleSchema.safeParse(JSON.parse(json))
    if (r.success) return r.data
  } catch {
    // fall through
  }
  return { type: 'interval', minutes: 60 }
}

const toReminder = (r: ReminderRaw): Reminder => ({
  id: r.id,
  kind: r.kind,
  text: r.text,
  schedule: parseSchedule(r.schedule_json),
  enabled: r.enabled === 1,
  petId: r.pet_id,
  lastShownAt: r.last_shown_at,
  snoozedUntil: r.snoozed_until,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export class ReminderRepository {
  constructor(private readonly db: DB) {}

  list(): Reminder[] {
    return (this.db.prepare('SELECT * FROM reminders ORDER BY created_at, rowid').all() as ReminderRaw[]).map(toReminder)
  }

  get(id: string): Reminder | undefined {
    const r = this.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as ReminderRaw | undefined
    return r ? toReminder(r) : undefined
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM reminders').get() as { n: number }).n
  }

  create(r: { kind: ReminderKind; text: string; schedule: ReminderSchedule; enabled: boolean; petId: string | null }): Reminder {
    const id = randomUUID()
    const t = now()
    this.db
      .prepare('INSERT INTO reminders (id, kind, text, schedule_json, enabled, pet_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, r.kind, r.text, JSON.stringify(ReminderScheduleSchema.parse(r.schedule)), r.enabled ? 1 : 0, r.petId, t, t)
    return this.get(id)!
  }

  update(
    id: string,
    patch: Partial<{ text: string; schedule: ReminderSchedule; enabled: boolean; petId: string | null; lastShownAt: string | null; snoozedUntil: string | null }>,
  ): Reminder {
    const cur = this.get(id)
    if (!cur) throw new Error('That reminder no longer exists.')
    const next = { ...cur, ...patch }
    this.db
      .prepare(
        'UPDATE reminders SET text = ?, schedule_json = ?, enabled = ?, pet_id = ?, last_shown_at = ?, snoozed_until = ?, updated_at = ? WHERE id = ?',
      )
      .run(next.text, JSON.stringify(ReminderScheduleSchema.parse(next.schedule)), next.enabled ? 1 : 0, next.petId, next.lastShownAt, next.snoozedUntil, now(), id)
    return this.get(id)!
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
  }
}

interface TaskRaw {
  id: string
  title: string
  due_at: string | null
  done: number
  done_at: string | null
  notified: number
  snoozed_until: string | null
  created_at: string
}

const toTask = (r: TaskRaw): TaskItem => ({
  id: r.id,
  title: r.title,
  dueAt: r.due_at,
  done: r.done === 1,
  doneAt: r.done_at,
  notified: r.notified === 1,
  snoozedUntil: r.snoozed_until,
  createdAt: r.created_at,
})

export class TaskRepository {
  constructor(private readonly db: DB) {}

  /** Open tasks first (soonest due first, then newest), then finished ones. */
  list(): TaskItem[] {
    return (
      this.db
        .prepare('SELECT * FROM tasks ORDER BY done, done_at DESC, due_at IS NULL, due_at, created_at DESC, rowid DESC')
        .all() as TaskRaw[]
    ).map(toTask)
  }

  get(id: string): TaskItem | undefined {
    const r = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRaw | undefined
    return r ? toTask(r) : undefined
  }

  count(): number {
    return (this.db.prepare('SELECT count(*) AS n FROM tasks').get() as { n: number }).n
  }

  create(t: { title: string; dueAt: string | null }): TaskItem {
    const id = randomUUID()
    this.db.prepare('INSERT INTO tasks (id, title, due_at, created_at) VALUES (?, ?, ?, ?)').run(id, t.title, t.dueAt, now())
    return this.get(id)!
  }

  update(id: string, patch: Partial<{ title: string; dueAt: string | null; done: boolean; notified: boolean; snoozedUntil: string | null }>): TaskItem {
    const cur = this.get(id)
    if (!cur) throw new Error('That task no longer exists.')
    const next = { ...cur, ...patch }
    // A new due time means the pet should remind you again.
    if (patch.dueAt !== undefined && patch.dueAt !== cur.dueAt) {
      next.notified = patch.notified ?? false
      next.snoozedUntil = null
    }
    const doneAt = next.done ? (cur.done ? cur.doneAt : now()) : null
    this.db
      .prepare('UPDATE tasks SET title = ?, due_at = ?, done = ?, done_at = ?, notified = ?, snoozed_until = ? WHERE id = ?')
      .run(next.title, next.dueAt, next.done ? 1 : 0, doneAt, next.notified ? 1 : 0, next.snoozedUntil, id)
    return this.get(id)!
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
  }

  clearDone(): number {
    return this.db.prepare('DELETE FROM tasks WHERE done = 1').run().changes
  }
}

export interface CareRow {
  petId: string
  stats: Record<string, number>
  lastAskAt: string | null
  updatedAt: string
}

export class CareRepository {
  constructor(private readonly db: DB) {}

  get(petId: string): CareRow | undefined {
    const r = this.db.prepare('SELECT * FROM pet_care WHERE pet_id = ?').get(petId) as
      | { pet_id: string; stats_json: string; last_ask_at: string | null; updated_at: string }
      | undefined
    if (!r) return undefined
    let stats: Record<string, number> = {}
    try {
      const v = JSON.parse(r.stats_json) as unknown
      if (v && typeof v === 'object') stats = Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'number' && Number.isFinite(x))) as Record<string, number>
    } catch {
      // a damaged row starts again from full
    }
    return { petId: r.pet_id, stats, lastAskAt: r.last_ask_at, updatedAt: r.updated_at }
  }

  set(petId: string, stats: Record<string, number>, lastAskAt: string | null): void {
    this.db
      .prepare(
        'INSERT INTO pet_care (pet_id, stats_json, last_ask_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(pet_id) DO UPDATE SET stats_json = excluded.stats_json, last_ask_at = excluded.last_ask_at, updated_at = excluded.updated_at',
      )
      .run(petId, JSON.stringify(stats), lastAskAt, now())
  }
}
