import { z } from 'zod'
import { TimeOfDaySchema } from './pets'

// ---- reminders ------------------------------------------------------------------------------

export const REMINDER_KINDS = ['break', 'water', 'stretch', 'bedtime', 'custom'] as const
export type ReminderKind = (typeof REMINDER_KINDS)[number]

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  break: 'Take a break',
  water: 'Drink some water',
  stretch: 'Stretch',
  bedtime: 'Bedtime',
  custom: 'Your own reminder',
}

/** What the pet says for each kind of reminder (the user's own text replaces it for custom ones). */
export const REMINDER_DEFAULT_TEXT: Record<ReminderKind, string> = {
  break: 'Time for a short break. Look away from the screen for a moment.',
  water: 'Have a drink of water.',
  stretch: 'Time to stand up and stretch.',
  bedtime: "It's getting late. Time to wind down for bed.",
  custom: 'Reminder',
}

export const MAX_REMINDERS = 50
export const MAX_TASKS = 500

export const ReminderScheduleSchema = z.discriminatedUnion('type', [
  /** Every few minutes while you're using the computer. */
  z.object({ type: z.literal('interval'), minutes: z.number().int().min(5).max(480) }).strict(),
  /** At a time of day, on the chosen days (0 = Sunday). */
  z
    .object({ type: z.literal('daily'), time: TimeOfDaySchema, days: z.array(z.number().int().min(0).max(6)).min(1).max(7) })
    .strict(),
])
export type ReminderSchedule = z.infer<typeof ReminderScheduleSchema>

export interface Reminder {
  id: string
  kind: ReminderKind
  /** What the pet says. */
  text: string
  schedule: ReminderSchedule
  enabled: boolean
  /** The pet that says it (null: whichever pet is on the desktop). */
  petId: string | null
  lastShownAt: string | null
  snoozedUntil: string | null
  createdAt: string
  updatedAt: string
}

export const ReminderCreateSchema = z
  .object({
    kind: z.enum(REMINDER_KINDS),
    text: z.string().trim().min(1).max(200).optional(),
    schedule: ReminderScheduleSchema,
    enabled: z.boolean().optional(),
    petId: z.uuid().nullable().optional(),
  })
  .strict()
export type ReminderCreate = z.infer<typeof ReminderCreateSchema>

export const ReminderPatchSchema = z
  .object({
    text: z.string().trim().min(1).max(200),
    schedule: ReminderScheduleSchema,
    enabled: z.boolean(),
    petId: z.uuid().nullable(),
  })
  .partial()
  .strict()
export type ReminderPatch = z.infer<typeof ReminderPatchSchema>

// ---- tasks ----------------------------------------------------------------------------------

export interface TaskItem {
  id: string
  title: string
  /** When it's due (ISO time), or null. The pet reminds you then. */
  dueAt: string | null
  done: boolean
  doneAt: string | null
  /** The pet already told you it's due. */
  notified: boolean
  snoozedUntil: string | null
  createdAt: string
}

const IsoTimeSchema = z.iso.datetime({ offset: true })

export const TaskCreateSchema = z
  .object({ title: z.string().trim().min(1).max(200), dueAt: IsoTimeSchema.nullable().optional() })
  .strict()
export type TaskCreate = z.infer<typeof TaskCreateSchema>

export const TaskPatchSchema = z
  .object({ title: z.string().trim().min(1).max(200), dueAt: IsoTimeSchema.nullable(), done: z.boolean() })
  .partial()
  .strict()
export type TaskPatch = z.infer<typeof TaskPatchSchema>

// ---- focus timer (Pomodoro) -----------------------------------------------------------------

export const POMODORO_PHASES = ['idle', 'focus', 'short-break', 'long-break'] as const
export type PomodoroPhase = (typeof POMODORO_PHASES)[number]

export interface PomodoroState {
  phase: PomodoroPhase
  /** When the current phase ends (ISO), or null when idle or paused. */
  endsAt: string | null
  /** Milliseconds left while paused. */
  pausedMs: number | null
  /** Focus sessions finished in the current round of sessions (resets after a long break). */
  round: number
  /** Focus sessions finished today. */
  doneToday: number
  day: string
}

export const POMODORO_ACTIONS = ['start-focus', 'start-break', 'pause', 'resume', 'stop', 'skip'] as const
export type PomodoroAction = (typeof POMODORO_ACTIONS)[number]

// ---- speech bubbles -------------------------------------------------------------------------

export const BUBBLE_ACTIONS = ['done', 'snooze', 'dismiss', 'start-break', 'start-focus'] as const
export type BubbleAction = (typeof BUBBLE_ACTIONS)[number]

export type BubbleSource =
  | { type: 'reminder'; id: string }
  | { type: 'task'; id: string }
  | { type: 'pomodoro'; phase: PomodoroPhase }
  | { type: 'test' }
  /** The pet asks for something (Care mode), or answers "Talk". */
  | { type: 'care'; petId: string }
  | { type: 'talk'; petId: string }

export interface Bubble {
  id: string
  text: string
  /** A short heading, e.g. "Reminder" or "Missed at 14:00". */
  title: string
  source: BubbleSource
  actions: BubbleAction[]
  /** The pet that says it, if one is on the desktop. */
  petId: string | null
  petName: string | null
  missed: boolean
  createdAt: string
  /** Play a soft chime when it appears (sound settings). */
  chime?: boolean
}

/** What the Activities page shows. */
export interface ActivitiesStatus {
  reminders: Reminder[]
  tasks: TaskItem[]
  pomodoro: PomodoroState
  /** Focus mode: on during a Pomodoro focus session, or turned on by hand. */
  focus: boolean
  focusManual: boolean
  quietNow: boolean
  /** Messages waiting to be seen, oldest first. */
  bubbles: Bubble[]
  /** Messages from the last 24 hours, newest first (kept in memory only). */
  recent: { bubble: Bubble; outcome: BubbleAction | 'shown' }[]
}

export const BubbleActSchema = z.object({ id: z.uuid(), action: z.enum(BUBBLE_ACTIONS) }).strict()

/** For the speech-bubble window. */
export interface BubbleHostApi {
  ready(): void
  onShow(cb: (b: Bubble | null) => void): () => void
  act(id: string, action: BubbleAction): void
  /** The bubble's content height in CSS pixels, so the window can fit it. */
  resize(height: number): void
}
