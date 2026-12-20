import { z } from 'zod'

/**
 * The activity history: a short local record of what you and your pets did together. Only events
 * inside MyPet are recorded (never what you type, browse or run elsewhere), task and reminder texts
 * are not copied into it, and it can be turned off, cleared, or kept for a limited time.
 */
export const HISTORY_KINDS = ['interaction', 'fed', 'water', 'play', 'rest', 'focus', 'reminder', 'task'] as const
export type HistoryKind = (typeof HISTORY_KINDS)[number]

export const HISTORY_LABELS: Record<HistoryKind, string> = {
  interaction: 'Petting and attention',
  fed: 'Meals',
  water: 'Water',
  play: 'Play',
  rest: 'Naps while you were away',
  focus: 'Focus sessions',
  reminder: 'Reminders done',
  task: 'Tasks done',
}

export const HISTORY_RETENTION_DAYS = [7, 30, 90, 365] as const

export const HistorySettingsSchema = z.object({
  /** Keep a history at all. Turning it off stops recording (what's there stays until cleared). */
  enabled: z.boolean(),
  /** Older entries are removed. */
  retentionDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]),
})
export type HistorySettings = z.infer<typeof HistorySettingsSchema>
export const DEFAULT_HISTORY_SETTINGS: HistorySettings = { enabled: true, retentionDays: 90 }

export interface HistoryEntry {
  id: number
  kind: HistoryKind
  petId: string | null
  petName: string | null
  /** A short, fixed word such as the toy ('ball') or reminder type ('water'); never your own text. */
  detail: string | null
  /** Focus time or nap length. */
  minutes: number | null
  /** Repeats merged into this entry (petting the pet many times in a row counts once, with a count). */
  count: number
  at: string
}

/** One day's totals. */
export interface HistoryDay {
  /** Local date, YYYY-MM-DD. */
  day: string
  counts: Partial<Record<HistoryKind, number>>
  focusMinutes: number
  restMinutes: number
}

export interface HistorySummary {
  from: string
  to: string
  days: HistoryDay[]
  totals: Partial<Record<HistoryKind, number>>
  focusMinutes: number
  restMinutes: number
}

export const HistoryQuerySchema = z
  .object({
    /** Local dates, YYYY-MM-DD, inclusive. */
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    kind: z.enum(HISTORY_KINDS).nullable().optional(),
    petId: z.string().max(64).nullable().optional(),
  })
  .strict()
export type HistoryQuery = z.infer<typeof HistoryQuerySchema>

export interface HistoryResult {
  summary: HistorySummary
  /** Newest first, at most 500. */
  entries: HistoryEntry[]
}
