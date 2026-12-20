import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { AppStateRepository, ReminderRepository, TaskRepository } from '@mypet/database'
import { inRange, minutesOf } from '@mypet/desktop-overlay'
import {
  MAX_REMINDERS,
  MAX_TASKS,
  REMINDER_DEFAULT_TEXT,
  type ActivitiesStatus,
  type ActivitySettings,
  type Bubble,
  type BubbleAction,
  type BubbleSource,
  type PomodoroAction,
  type PomodoroState,
  type Reminder,
  type ReminderCreate,
  type ReminderPatch,
  type ReminderSettings,
  type TaskCreate,
  type TaskItem,
  type TaskPatch,
} from '@mypet/shared-types'

/** A reminder within this long of its time counts as on time; later than that, it was missed. */
export const ON_TIME_MS = 2 * 60_000
/** Missed reminders older than this aren't mentioned. */
export const MISSED_WINDOW_MS = 12 * 3600_000
const MAX_QUEUE = 10
const MAX_RECENT = 50
const RECENT_MS = 24 * 3600_000
const POMODORO_KEY = 'pomodoro'
const SEEDED_KEY = 'reminders-seeded'

/** Repeating reminders that wait during focus sessions and quiet hours. */
const HOLDABLE = new Set(['break', 'water', 'stretch'])

export interface Speaker {
  petId: string
  petName: string
}

export interface ActivityDeps {
  db: Database.Database
  now?: () => Date
  reminderSettings: () => ReminderSettings
  activitySettings: () => ActivitySettings
  /** The pet that should say something (the preferred one if it's on the desktop), or null. */
  speaker: (preferredPetId: string | null) => Speaker | null
  /** Something on the Activities page changed (or a bubble was added or answered). */
  changed: () => void
  /** For the activity history: a focus session ended, a reminder or task was marked done. */
  record?: (kind: 'focus' | 'reminder' | 'task', opts: { minutes?: number; detail?: string }) => void
}

const hhmm = (d: Date): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const dayOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const ms = (iso: string | null): number | null => (iso ? Date.parse(iso) : null)

/** The most recent time a daily reminder was due at or before `now` (looking back up to a week), or null. */
export function lastDailyOccurrence(time: string, days: number[], now: Date): Date | null {
  const m = minutesOf(time)
  if (m === null) return null
  for (let back = 0; back <= 7; back++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, Math.floor(m / 60), m % 60, 0, 0)
    if (d.getTime() <= now.getTime() && days.includes(d.getDay())) return d
  }
  return null
}

const IDLE_POMODORO = (now: Date): PomodoroState => ({ phase: 'idle', endsAt: null, pausedMs: null, round: 0, doneToday: 0, day: dayOf(now) })

/**
 * Reminders, tasks with due times and the focus timer. Decides when the pet should say something
 * and keeps the queue of speech bubbles; showing them is the bubble window's job. No Electron here,
 * and the clock is injectable, so all of this is unit-tested.
 */
export class ActivityService {
  readonly reminders: ReminderRepository
  readonly tasks: TaskRepository
  private readonly state: AppStateRepository
  private readonly now: () => Date
  private queue: Bubble[] = []
  private recent: { bubble: Bubble; outcome: BubbleAction | 'shown'; at: number }[] = []
  /** When each repeating reminder started counting (this session, or since you came back). */
  private intervalBase = new Map<string, number>()
  private pomo: PomodoroState
  private focusManual = false
  private away = false
  private started = false

  constructor(private readonly deps: ActivityDeps) {
    this.reminders = new ReminderRepository(deps.db)
    this.tasks = new TaskRepository(deps.db)
    this.state = new AppStateRepository(deps.db)
    this.now = deps.now ?? (() => new Date())
    this.pomo = this.state.get<PomodoroState>(POMODORO_KEY) ?? IDLE_POMODORO(this.now())
  }

  /** First run: add the usual reminders, switched off, so they are one click away. */
  seedDefaults(): void {
    if (this.state.get<boolean>(SEEDED_KEY) || this.reminders.count() > 0) return
    this.reminders.create({ kind: 'break', text: REMINDER_DEFAULT_TEXT.break, schedule: { type: 'interval', minutes: 60 }, enabled: false, petId: null })
    this.reminders.create({ kind: 'water', text: REMINDER_DEFAULT_TEXT.water, schedule: { type: 'interval', minutes: 90 }, enabled: false, petId: null })
    this.reminders.create({ kind: 'stretch', text: REMINDER_DEFAULT_TEXT.stretch, schedule: { type: 'interval', minutes: 120 }, enabled: false, petId: null })
    this.reminders.create({
      kind: 'bedtime',
      text: REMINDER_DEFAULT_TEXT.bedtime,
      schedule: { type: 'daily', time: '23:00', days: [0, 1, 2, 3, 4, 5, 6] },
      enabled: false,
      petId: null,
    })
    this.state.set(SEEDED_KEY, true)
  }

  /** Call once at startup: repeating reminders count from now; a timer that ran out long ago stops quietly. */
  start(): void {
    const t = this.now().getTime()
    for (const r of this.reminders.list()) if (r.schedule.type === 'interval') this.intervalBase.set(r.id, t)
    if (this.pomo.endsAt && (ms(this.pomo.endsAt) ?? 0) < t - ON_TIME_MS) this.setPomodoro({ ...this.pomo, phase: 'idle', endsAt: null, pausedMs: null })
    this.started = true
    this.tick()
  }

  // ---- status --------------------------------------------------------------------------------

  get focus(): boolean {
    return this.pomo.phase === 'focus' || this.focusManual
  }

  quietNow(): boolean {
    const d = this.now()
    return inRange(d.getHours() * 60 + d.getMinutes(), this.deps.activitySettings().quietHours)
  }

  status(): ActivitiesStatus {
    const cutoff = this.now().getTime() - RECENT_MS
    this.recent = this.recent.filter((r) => r.at >= cutoff)
    return {
      reminders: this.reminders.list(),
      tasks: this.tasks.list(),
      pomodoro: this.pomodoroNow(),
      focus: this.focus,
      focusManual: this.focusManual,
      quietNow: this.quietNow(),
      bubbles: [...this.queue],
      recent: this.recent.map(({ bubble, outcome }) => ({ bubble, outcome })),
    }
  }

  /** The bubble to show now, if any. */
  head(): Bubble | null {
    return this.queue[0] ?? null
  }

  private pomodoroNow(): PomodoroState {
    const today = dayOf(this.now())
    return this.pomo.day === today ? { ...this.pomo } : { ...this.pomo, doneToday: 0, day: today }
  }

  // ---- reminders and tasks -------------------------------------------------------------------

  createReminder(input: ReminderCreate): Reminder {
    if (this.reminders.count() >= MAX_REMINDERS) throw new Error(`You can have up to ${MAX_REMINDERS} reminders.`)
    const text = input.text ?? REMINDER_DEFAULT_TEXT[input.kind]
    const r = this.reminders.create({ kind: input.kind, text, schedule: input.schedule, enabled: input.enabled ?? true, petId: input.petId ?? null })
    if (r.schedule.type === 'interval') this.intervalBase.set(r.id, this.now().getTime())
    // A new daily reminder counts from now, so a time earlier today isn't reported as missed.
    this.reminders.update(r.id, { lastShownAt: this.now().toISOString() })
    this.deps.changed()
    return this.reminders.get(r.id)!
  }

  updateReminder(id: string, patch: ReminderPatch): Reminder {
    const before = this.reminders.get(id)
    if (!before) throw new Error('That reminder no longer exists.')
    const extra: { lastShownAt?: string; snoozedUntil?: null } = {}
    const rescheduled = patch.schedule !== undefined && JSON.stringify(patch.schedule) !== JSON.stringify(before.schedule)
    if (rescheduled || (patch.enabled === true && !before.enabled)) {
      extra.lastShownAt = this.now().toISOString()
      extra.snoozedUntil = null
      this.intervalBase.set(id, this.now().getTime())
    }
    const r = this.reminders.update(id, { ...patch, ...extra })
    if (r.schedule.type !== 'interval') this.intervalBase.delete(id)
    this.dropBubbles((s) => s.type === 'reminder' && s.id === id && (patch.enabled === false || rescheduled))
    this.deps.changed()
    return r
  }

  deleteReminder(id: string): void {
    this.reminders.delete(id)
    this.intervalBase.delete(id)
    this.dropBubbles((s) => s.type === 'reminder' && s.id === id)
    this.deps.changed()
  }

  createTask(input: TaskCreate): TaskItem {
    if (this.tasks.count() >= MAX_TASKS) throw new Error(`You can have up to ${MAX_TASKS} tasks. Clear finished ones first.`)
    const t = this.tasks.create({ title: input.title, dueAt: input.dueAt ?? null })
    this.deps.changed()
    return t
  }

  updateTask(id: string, patch: TaskPatch): TaskItem {
    const wasDone = this.tasks.get(id)?.done ?? false
    const t = this.tasks.update(id, patch)
    if (patch.done && !wasDone) this.deps.record?.('task', {})
    if (patch.done || patch.dueAt !== undefined) this.dropBubbles((s) => s.type === 'task' && s.id === id)
    this.deps.changed()
    return t
  }

  deleteTask(id: string): void {
    this.tasks.delete(id)
    this.dropBubbles((s) => s.type === 'task' && s.id === id)
    this.deps.changed()
  }

  clearDoneTasks(): number {
    const n = this.tasks.clearDone()
    this.deps.changed()
    return n
  }

  // ---- focus ---------------------------------------------------------------------------------

  setFocus(on: boolean): void {
    this.focusManual = on
    this.deps.changed()
  }

  /** You stepped away from the computer (system idle time) or came back. Repeating reminders restart when you're back. */
  setAway(away: boolean): void {
    if (away === this.away) return
    this.away = away
    if (!away) {
      const t = this.now().getTime()
      for (const id of this.intervalBase.keys()) this.intervalBase.set(id, t)
    }
  }

  pomodoro(action: PomodoroAction): void {
    const s = this.pomodoroNow()
    const t = this.now().getTime()
    const set = this.deps.reminderSettings()
    const endIn = (minutes: number): string => new Date(t + minutes * 60_000).toISOString()
    switch (action) {
      case 'start-focus':
        this.setPomodoro({ ...s, phase: 'focus', endsAt: endIn(set.focusMinutes), pausedMs: null })
        break
      case 'start-break': {
        const long = s.round > 0 && s.round % set.longBreakEvery === 0
        this.setPomodoro({ ...s, phase: long ? 'long-break' : 'short-break', endsAt: endIn(long ? set.longBreakMinutes : set.shortBreakMinutes), pausedMs: null })
        // A break counts as a break: repeating break reminders start again from now.
        for (const id of this.intervalBase.keys()) this.intervalBase.set(id, t)
        break
      }
      case 'pause':
        if (s.endsAt) this.setPomodoro({ ...s, endsAt: null, pausedMs: Math.max(0, (ms(s.endsAt) ?? t) - t) })
        break
      case 'resume':
        if (s.pausedMs !== null && s.phase !== 'idle') this.setPomodoro({ ...s, endsAt: new Date(t + s.pausedMs).toISOString(), pausedMs: null })
        break
      case 'stop':
        this.setPomodoro({ ...s, phase: 'idle', endsAt: null, pausedMs: null })
        break
      case 'skip':
        if (s.phase !== 'idle') {
          // Finished early: count the minutes actually spent.
          const left = s.endsAt ? Math.max(0, (ms(s.endsAt) ?? t) - t) : (s.pausedMs ?? 0)
          this.finishPhase({ ...s, endsAt: new Date(t).toISOString(), pausedMs: null }, false, Math.max(0, set.focusMinutes - left / 60_000))
        }
        break
    }
    this.dropBubbles((src) => src.type === 'pomodoro')
    this.deps.changed()
  }

  private setPomodoro(s: PomodoroState): void {
    this.pomo = s
    this.state.set(POMODORO_KEY, s)
  }

  /** The current phase has ended: count it, and offer (or start) the next one. */
  private finishPhase(s: PomodoroState, announce: boolean, spentMinutes?: number): void {
    const set = this.deps.reminderSettings()
    if (s.phase === 'focus') {
      this.deps.record?.('focus', { minutes: spentMinutes ?? set.focusMinutes })
      const done: PomodoroState = { ...s, round: s.round + 1, doneToday: s.doneToday + 1, phase: 'idle', endsAt: null, pausedMs: null }
      this.setPomodoro(done)
      const long = done.round % set.longBreakEvery === 0
      const minutes = long ? set.longBreakMinutes : set.shortBreakMinutes
      if (set.autoContinue) this.pomodoro('start-break')
      if (announce) {
        const text = set.autoContinue
          ? `Focus session done! Your ${minutes}-minute break has started.`
          : `Focus session done! Time for a ${minutes}-minute ${long ? 'long ' : ''}break.`
        this.push({ title: 'Focus timer', text, source: { type: 'pomodoro', phase: 'focus' }, actions: set.autoContinue ? ['dismiss'] : ['start-break', 'dismiss'] }, null)
      }
    } else if (s.phase !== 'idle') {
      const wasLong = s.phase === 'long-break'
      this.setPomodoro({ ...s, round: wasLong ? 0 : s.round, phase: 'idle', endsAt: null, pausedMs: null })
      if (set.autoContinue) this.pomodoro('start-focus')
      if (announce) {
        const text = set.autoContinue ? "Break's over. The next focus session has started." : "Break's over. Ready for another focus session?"
        this.push({ title: 'Focus timer', text, source: { type: 'pomodoro', phase: s.phase }, actions: set.autoContinue ? ['dismiss'] : ['start-focus', 'dismiss'] }, null)
      }
    }
  }

  // ---- the clock -------------------------------------------------------------------------------

  /** Check what's due. Called every few seconds by the app (and by tests with a fake clock). */
  tick(): void {
    if (!this.started) return
    const now = this.now()
    const t = now.getTime()
    const set = this.deps.reminderSettings()
    // Day changes reset today's count.
    if (this.pomo.day !== dayOf(now)) this.setPomodoro(this.pomodoroNow())
    if (this.pomo.endsAt && (ms(this.pomo.endsAt) ?? Infinity) <= t) {
      this.finishPhase(this.pomo, set.enabled)
      this.deps.changed()
    }
    const hold = set.holdWhenFocused && (this.focus || this.quietNow())
    for (const r of this.reminders.list()) {
      if (!r.enabled) continue
      this.checkReminder(r, now, set, hold)
    }
    for (const task of this.tasks.list()) {
      if (task.done || !task.dueAt) continue
      this.checkTask(task, now, set)
    }
  }

  private checkReminder(r: Reminder, now: Date, set: ReminderSettings, hold: boolean): void {
    const t = now.getTime()
    const snoozed = ms(r.snoozedUntil)
    if (snoozed !== null) {
      if (snoozed > t) return
      this.reminders.update(r.id, { snoozedUntil: null, lastShownAt: now.toISOString() })
      if (set.enabled) this.showReminder(r, false, null)
      return
    }
    if (r.schedule.type === 'interval') {
      if (this.away) return
      const base = this.intervalBase.get(r.id) ?? t
      if (!this.intervalBase.has(r.id)) this.intervalBase.set(r.id, t)
      if (t - base < r.schedule.minutes * 60_000) return
      if (hold && HOLDABLE.has(r.kind)) return
      this.intervalBase.set(r.id, t)
      this.reminders.update(r.id, { lastShownAt: now.toISOString() })
      if (set.enabled) this.showReminder(r, false, null)
      return
    }
    const due = lastDailyOccurrence(r.schedule.time, r.schedule.days, now)
    if (!due) return
    const since = ms(r.lastShownAt) ?? ms(r.createdAt) ?? 0
    if (due.getTime() <= since) return
    this.reminders.update(r.id, { lastShownAt: now.toISOString() })
    const late = t - due.getTime()
    if (!set.enabled) return
    if (late <= ON_TIME_MS) this.showReminder(r, false, null)
    else if (late <= MISSED_WINDOW_MS && set.showMissed) this.showReminder(r, true, due)
  }

  private showReminder(r: Reminder, missed: boolean, at: Date | null): void {
    this.push(
      {
        title: missed && at ? `Missed at ${hhmm(at)}` : r.kind === 'custom' ? 'Reminder' : REMINDER_KIND_TITLES[r.kind],
        text: r.text,
        source: { type: 'reminder', id: r.id },
        actions: missed ? ['dismiss'] : ['done', 'snooze', 'dismiss'],
        missed,
      },
      r.petId,
    )
  }

  private checkTask(task: TaskItem, now: Date, set: ReminderSettings): void {
    const t = now.getTime()
    const snoozed = ms(task.snoozedUntil)
    if (snoozed !== null) {
      if (snoozed > t) return
      this.tasks.update(task.id, { snoozedUntil: null, notified: true })
      if (set.enabled) this.push({ title: 'Task', text: task.title, source: { type: 'task', id: task.id }, actions: ['done', 'snooze', 'dismiss'] }, null)
      return
    }
    if (task.notified) return
    const due = ms(task.dueAt) ?? Infinity
    if (due > t) return
    this.tasks.update(task.id, { notified: true })
    if (!set.enabled) return
    const late = t - due
    if (late <= ON_TIME_MS) this.push({ title: 'Task due', text: task.title, source: { type: 'task', id: task.id }, actions: ['done', 'snooze', 'dismiss'] }, null)
    else if (set.showMissed)
      this.push(
        { title: `Overdue since ${hhmm(new Date(due))}`, text: task.title, source: { type: 'task', id: task.id }, actions: ['done', 'snooze', 'dismiss'], missed: true },
        null,
      )
  }

  // ---- bubbles ---------------------------------------------------------------------------------

  /** A pet says something that needs no answer (Care mode asking, or "Talk"). */
  say(petId: string, title: string, text: string, source: BubbleSource): void {
    this.dropBubbles((s) => JSON.stringify(s) === JSON.stringify(source))
    this.push({ title, text, source, actions: ['dismiss'] }, petId)
  }

  /** A sample message, so you can see where bubbles appear. */
  test(): void {
    this.push({ title: 'Hello!', text: "This is how I'll remind you of things.", source: { type: 'test' }, actions: ['dismiss'] }, null)
    this.deps.changed()
  }

  private push(b: Omit<Bubble, 'id' | 'petId' | 'petName' | 'createdAt' | 'missed'> & { missed?: boolean }, preferredPet: string | null): void {
    const same = (s: BubbleSource): boolean => JSON.stringify(s) === JSON.stringify(b.source)
    if (this.queue.some((q) => same(q.source))) return
    const who = this.deps.speaker(preferredPet)
    const bubble: Bubble = {
      ...b,
      missed: b.missed ?? false,
      id: randomUUID(),
      petId: who?.petId ?? null,
      petName: who?.petName ?? null,
      createdAt: this.now().toISOString(),
    }
    this.queue.push(bubble)
    while (this.queue.length > MAX_QUEUE) this.remember(this.queue.shift()!, 'dismiss')
    this.deps.changed()
  }

  private remember(bubble: Bubble, outcome: BubbleAction | 'shown'): void {
    this.recent.unshift({ bubble, outcome, at: this.now().getTime() })
    if (this.recent.length > MAX_RECENT) this.recent.length = MAX_RECENT
  }

  private dropBubbles(match: (s: BubbleSource) => boolean): void {
    const keep: Bubble[] = []
    for (const b of this.queue) {
      if (match(b.source)) this.remember(b, 'dismiss')
      else keep.push(b)
    }
    this.queue = keep
  }

  /** You answered a bubble (in the bubble or on the Activities page). */
  act(id: string, action: BubbleAction): void {
    const i = this.queue.findIndex((b) => b.id === id)
    if (i < 0) return
    const [b] = this.queue.splice(i, 1) as [Bubble]
    if (!b.actions.includes(action)) {
      this.queue.splice(i, 0, b)
      throw new Error('That choice is not available for this message.')
    }
    this.remember(b, action)
    const snoozeUntil = new Date(this.now().getTime() + this.deps.reminderSettings().snoozeMinutes * 60_000).toISOString()
    const src = b.source
    if (src.type === 'reminder' && action === 'snooze' && this.reminders.get(src.id)) this.reminders.update(src.id, { snoozedUntil: snoozeUntil })
    if (src.type === 'reminder' && action === 'done') this.deps.record?.('reminder', { detail: this.reminders.get(src.id)?.kind ?? 'custom' })
    if (src.type === 'task' && this.tasks.get(src.id)) {
      if (action === 'done' && !this.tasks.get(src.id)!.done) this.deps.record?.('task', {})
      if (action === 'done') this.tasks.update(src.id, { done: true })
      if (action === 'snooze') this.tasks.update(src.id, { snoozedUntil: snoozeUntil })
    }
    if (action === 'start-break' || action === 'start-focus') {
      this.pomodoro(action)
      return
    }
    this.deps.changed()
  }

  /** A pet was deleted: its reminders are said by whichever pet is on the desktop. */
  petRemoved(petId: string): void {
    for (const b of this.queue) if (b.petId === petId) Object.assign(b, { petId: null, petName: null })
  }
}

const REMINDER_KIND_TITLES: Record<Exclude<Reminder['kind'], 'custom'>, string> = {
  break: 'Break time',
  water: 'Water',
  stretch: 'Stretch',
  bedtime: 'Bedtime',
}

