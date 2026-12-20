import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureConnection, migrate } from '@mypet/database'
import { DEFAULT_SETTINGS, type ActivitySettings, type ReminderSettings } from '@mypet/shared-types'
import { ActivityService, lastDailyOccurrence } from './activity-service'

let dir: string
let db: Database.Database
let clock: Date
let reminderSettings: ReminderSettings
let activity: ActivitySettings
let changes: number
let svc: ActivityService
let recorded: string[]

const at = (h: number, m = 0, day = 16): Date => new Date(2026, 11, day, h, m, 0, 0) // 16 Dec 2026 is a Wednesday
const advance = (minutes: number): void => {
  clock = new Date(clock.getTime() + minutes * 60_000)
  svc.tick()
}
const make = (): ActivityService =>
  new ActivityService({
    db,
    now: () => clock,
    reminderSettings: () => reminderSettings,
    activitySettings: () => activity,
    speaker: (preferred) => ({ petId: preferred ?? 'pet-1', petName: 'Chelsea' }),
    changed: () => changes++,
    record: (kind, o) => recorded.push(`${kind}${o.detail ? `:${o.detail}` : ''}${o.minutes !== undefined ? `:${Math.round(o.minutes)}` : ''}`),
  })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-act-'))
  db = new Database(join(dir, 'db.sqlite'))
  configureConnection(db)
  migrate(db)
  clock = at(9)
  reminderSettings = { ...DEFAULT_SETTINGS.reminders }
  activity = { ...DEFAULT_SETTINGS.activity }
  changes = 0
  recorded = []
  svc = make()
  svc.start()
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('lastDailyOccurrence', () => {
  it('finds the latest time on one of the chosen days', () => {
    expect(lastDailyOccurrence('08:30', [0, 1, 2, 3, 4, 5, 6], at(9))).toEqual(at(8, 30))
    expect(lastDailyOccurrence('10:00', [0, 1, 2, 3, 4, 5, 6], at(9))).toEqual(at(10, 0, 15))
    // Weekdays only, on a Sunday (20 Dec): last Friday.
    expect(lastDailyOccurrence('10:00', [1, 2, 3, 4, 5], at(12, 0, 20))).toEqual(at(10, 0, 18))
  })
})

describe('ActivityService', () => {
  it('adds the usual reminders once, switched off', () => {
    svc.seedDefaults()
    svc.seedDefaults()
    const list = svc.reminders.list()
    expect(list.map((r) => r.kind)).toEqual(['break', 'water', 'stretch', 'bedtime'])
    expect(list.every((r) => !r.enabled)).toBe(true)
    for (const r of list) svc.deleteReminder(r.id)
    svc.seedDefaults()
    expect(svc.reminders.list()).toHaveLength(0)
  })

  it('repeating reminders count time at the computer, wait while you are away, and snooze', () => {
    const r = svc.createReminder({ kind: 'water', schedule: { type: 'interval', minutes: 30 } })
    advance(29)
    expect(svc.head()).toBeNull()
    advance(1)
    const b = svc.head()!
    expect(b).toMatchObject({ title: 'Water', text: 'Have a drink of water.', petName: 'Chelsea', actions: ['done', 'snooze', 'dismiss'] })
    // Only one bubble per reminder at a time.
    advance(30)
    expect(svc.status().bubbles).toHaveLength(1)
    svc.act(b.id, 'snooze')
    expect(svc.head()).toBeNull()
    advance(9)
    expect(svc.head()).toBeNull()
    advance(1)
    expect(svc.head()?.source).toEqual({ type: 'reminder', id: r.id })
    svc.act(svc.head()!.id, 'done')
    // Away for 40 minutes: nothing fires, and the count restarts when you're back.
    svc.setAway(true)
    advance(40)
    expect(svc.head()).toBeNull()
    svc.setAway(false)
    advance(29)
    expect(svc.head()).toBeNull()
    advance(1)
    expect(svc.head()).not.toBeNull()
    expect(svc.status().recent.map((x) => x.outcome)).toEqual(['done', 'snooze'])
  })

  it('holds break, water and stretch reminders during focus and quiet hours, but not your own', () => {
    svc.createReminder({ kind: 'stretch', schedule: { type: 'interval', minutes: 20 } })
    const own = svc.createReminder({ kind: 'custom', text: 'Check the oven', schedule: { type: 'interval', minutes: 20 } })
    svc.setFocus(true)
    advance(25)
    expect(svc.status().bubbles.map((b) => b.source)).toEqual([{ type: 'reminder', id: own.id }])
    svc.setFocus(false)
    advance(1)
    expect(svc.status().bubbles).toHaveLength(2)
    for (const b of svc.status().bubbles) svc.act(b.id, 'dismiss')

    activity = { ...activity, quietHours: { from: '09:00', to: '12:00' } }
    expect(svc.quietNow()).toBe(true)
    advance(25)
    expect(svc.status().bubbles.map((b) => b.text)).toEqual(['Check the oven'])
    reminderSettings = { ...reminderSettings, holdWhenFocused: false }
    advance(1)
    expect(svc.status().bubbles).toHaveLength(2)
  })

  it('daily reminders: on time, missed while the app was closed (once), and not for times before they were made', () => {
    clock = at(7)
    const r = svc.createReminder({ kind: 'custom', text: 'Take my pills', schedule: { type: 'daily', time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] } })
    advance(59)
    expect(svc.head()).toBeNull()
    advance(1)
    expect(svc.head()).toMatchObject({ title: 'Reminder', text: 'Take my pills', missed: false })
    svc.act(svc.head()!.id, 'done')
    advance(60)
    expect(svc.head()).toBeNull()

    // The app is closed overnight and starts at 09:30 the next day: one "missed" message.
    clock = at(9, 30, 17)
    const again = make()
    again.start()
    expect(again.head()).toMatchObject({ title: 'Missed at 08:00', missed: true, actions: ['dismiss'] })
    expect(again.status().bubbles).toHaveLength(1)
    // Turned off: no message about it.
    clock = at(9, 30, 18)
    reminderSettings = { ...reminderSettings, showMissed: false }
    const third = make()
    third.start()
    expect(third.head()).toBeNull()
    expect(third.reminders.get(r.id)?.lastShownAt).toBe(clock.toISOString())
  })

  it('tasks: due, done from the bubble, overdue on start, snooze', () => {
    const t = svc.createTask({ title: 'Send the report', dueAt: at(9, 10).toISOString() })
    advance(9)
    expect(svc.head()).toBeNull()
    advance(1)
    expect(svc.head()).toMatchObject({ title: 'Task due', text: 'Send the report' })
    svc.act(svc.head()!.id, 'done')
    expect(svc.tasks.get(t.id)).toMatchObject({ done: true })
    expect(() => svc.act('00000000-0000-4000-8000-000000000000', 'done')).not.toThrow()

    const late = svc.createTask({ title: 'Call the vet', dueAt: at(8).toISOString() })
    svc.tick()
    expect(svc.head()).toMatchObject({ title: 'Overdue since 08:00', missed: true })
    svc.act(svc.head()!.id, 'snooze')
    advance(10)
    expect(svc.head()?.source).toEqual({ type: 'task', id: late.id })
    // Moving the due time clears the bubble and reminds again at the new time.
    svc.updateTask(late.id, { dueAt: at(12).toISOString() })
    expect(svc.head()).toBeNull()
    expect(svc.clearDoneTasks()).toBe(1)
  })

  it('focus timer: focus, break offer, long break after four, pause and resume, survives a restart', () => {
    reminderSettings = { ...reminderSettings, focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4 }
    svc.pomodoro('start-focus')
    expect(svc.focus).toBe(true)
    advance(10)
    svc.pomodoro('pause')
    advance(30)
    expect(svc.head()).toBeNull()
    svc.pomodoro('resume')
    // Restarting the app keeps the timer.
    const restarted = make()
    restarted.start()
    expect(restarted.status().pomodoro).toMatchObject({ phase: 'focus' })
    advance(15)
    const offer = svc.head()!
    expect(offer).toMatchObject({ title: 'Focus timer', actions: ['start-break', 'dismiss'] })
    expect(offer.text).toContain('5-minute break')
    expect(svc.focus).toBe(false)
    svc.act(offer.id, 'start-break')
    expect(svc.status().pomodoro).toMatchObject({ phase: 'short-break', round: 1, doneToday: 1 })
    advance(5)
    expect(svc.head()).toMatchObject({ actions: ['start-focus', 'dismiss'] })
    for (let i = 0; i < 3; i++) {
      svc.act(svc.head()!.id, 'start-focus')
      advance(25)
      svc.act(svc.head()!.id, 'start-break')
      if (i < 2) advance(5)
    }
    expect(svc.status().pomodoro).toMatchObject({ phase: 'long-break', round: 4, doneToday: 4 })
    advance(15)
    expect(svc.status().pomodoro).toMatchObject({ phase: 'idle', round: 0 })
    svc.pomodoro('start-focus')
    svc.pomodoro('stop')
    expect(svc.status().pomodoro.phase).toBe('idle')
  })

  it('a timer that ran out long before the app started stops quietly; turning reminders off shows nothing', () => {
    svc.pomodoro('start-focus')
    clock = at(13)
    const later = make()
    later.start()
    expect(later.status().pomodoro.phase).toBe('idle')
    expect(later.head()).toBeNull()

    reminderSettings = { ...reminderSettings, enabled: false }
    later.createReminder({ kind: 'break', schedule: { type: 'interval', minutes: 5 } })
    clock = new Date(clock.getTime() + 6 * 60_000)
    later.tick()
    expect(later.head()).toBeNull()
  })
})

describe('activity history hooks', () => {
  it('records focus minutes (whole or finished early), reminders marked done, and each task once', () => {
    svc.pomodoro('start-focus')
    advance(reminderSettings.focusMinutes)
    svc.pomodoro('stop')
    svc.pomodoro('start-focus')
    advance(10)
    svc.pomodoro('skip') // finished early
    expect(recorded).toEqual([`focus:${reminderSettings.focusMinutes}`, 'focus:10'])

    const r = svc.createReminder({ kind: 'water', schedule: { type: 'interval', minutes: 30 } })
    void r
    advance(30)
    svc.act(svc.head()!.id, 'done')
    expect(recorded.at(-1)).toBe('reminder:water')

    const t = svc.createTask({ title: 'Brush Chelsea', dueAt: null })
    svc.updateTask(t.id, { done: true })
    svc.updateTask(t.id, { done: true })
    expect(recorded.filter((x) => x === 'task')).toHaveLength(1)
    expect(recorded.join(' ')).not.toContain('Brush')
  })
})

