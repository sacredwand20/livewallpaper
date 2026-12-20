import { z } from 'zod'
import { CompanionSettingsSchema, DEFAULT_COMPANION_SETTINGS } from './companion'
import { DEFAULT_GENERATION_SETTINGS, GenerationSettingsSchema } from './generation'
import { DEFAULT_PERFORMANCE_SETTINGS, PerformanceSettingsSchema } from './performance'
import { DEFAULT_HISTORY_SETTINGS, HistorySettingsSchema } from './history'
import { DEFAULT_SPEECH_SETTINGS, SpeechSettingsSchema } from './speech'

export const InteractionModeSchema = z.enum(['interactive', 'click-through'])
export type InteractionMode = z.infer<typeof InteractionModeSchema>

export const ThemeSchema = z.enum(['system', 'light', 'dark'])
export type Theme = z.infer<typeof ThemeSchema>

export const DisplaySettingsSchema = z.object({
  /** Whether the active pet is shown on the desktop. */
  petVisible: z.boolean(),
  /** Interactive: the pet can be clicked and dragged. Click-through: the mouse ignores the pet. */
  interaction: InteractionModeSchema,
  /** Keep the pet above other windows. When off, other windows can cover it. */
  alwaysOnTop: z.boolean(),
  /** Windows: keep pets just above the desktop, behind every window (needs the desktop helper). */
  desktopOnly: z.boolean(),
})

export const StartupSettingsSchema = z.object({
  launchAtLogin: z.boolean(),
  startHidden: z.boolean(),
})

export const AppearanceSettingsSchema = z.object({
  theme: ThemeSchema,
})

export const NoticeSettingsSchema = z.object({
  trayHintShown: z.boolean(),
})

export const ActivitySettingsSchema = z.object({
  /** Pets choose what to do on their own (sit, sleep, walk...). Off: they stay in their idle pose. */
  autonomous: z.boolean(),
  /** Pets that have sleeping artwork nap while you're away from the computer. */
  sleepWhenAway: z.boolean(),
  /** Minutes without keyboard or mouse use before you count as away. */
  awayMinutes: z.number().int().min(1).max(120),
  /** Windows: pets hold still while a full-screen app or game is in front. */
  pauseInFullscreen: z.boolean(),
  /** Quiet hours: pets stay calm (no running about, fewer lively moves). Null: none. */
  quietHours: z
    .object({ from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
    .strict()
    .nullable(),
})
export type ActivitySettings = z.infer<typeof ActivitySettingsSchema>

export const WallpaperSettingsSchema = z.object({
  /** Windows: show the live wallpaper in the desktop's wallpaper layer. */
  enabled: z.boolean(),
  /** Pets in the wallpaper react to the mouse over the bare desktop. */
  interactive: z.boolean(),
  /** Stop animating the wallpaper while running on battery. */
  pauseOnBattery: z.boolean(),
})
export type WallpaperSettings = z.infer<typeof WallpaperSettingsSchema>

export const ReminderSettingsSchema = z.object({
  /** Reminders, due tasks and the focus timer can show messages. */
  enabled: z.boolean(),
  /** Show messages in a speech bubble next to a pet on the desktop. */
  bubbles: z.boolean(),
  /** When no pet is on the desktop, show a Windows notification instead. */
  systemNotifications: z.boolean(),
  /** How long "Snooze" waits. */
  snoozeMinutes: z.number().int().min(1).max(120),
  /** Hold repeating reminders (break, water, stretch) during focus sessions and quiet hours. */
  holdWhenFocused: z.boolean(),
  /** On start, tell you about reminders and tasks that came due while the app wasn't running. */
  showMissed: z.boolean(),
  focusMinutes: z.number().int().min(5).max(120),
  shortBreakMinutes: z.number().int().min(1).max(60),
  longBreakMinutes: z.number().int().min(5).max(60),
  /** A long break after this many focus sessions. */
  longBreakEvery: z.number().int().min(2).max(8),
  /** Start the next break or focus session without asking. */
  autoContinue: z.boolean(),
})
export type ReminderSettings = z.infer<typeof ReminderSettingsSchema>

export const CareSettingsSchema = z.object({
  /** Off: no needs. Companion: gentle needs that never drop below 40%. Care: lower, and the pet asks. */
  mode: z.enum(['off', 'companion', 'care']),
})
export type CareSettings = z.infer<typeof CareSettingsSchema>

export const SoundSettingsSchema = z.object({
  /** Pets play the sounds you gave them. */
  enabled: z.boolean(),
  volume: z.number().min(0).max(1),
  muteInQuietHours: z.boolean(),
  muteWhenFocused: z.boolean(),
  /** A soft chime (made by the app, not a recording) when a pet has a message for you. */
  messageChime: z.boolean(),
})
export type SoundSettings = z.infer<typeof SoundSettingsSchema>

export const SettingsSchema = z.object({
  display: DisplaySettingsSchema,
  startup: StartupSettingsSchema,
  appearance: AppearanceSettingsSchema,
  notices: NoticeSettingsSchema,
  activity: ActivitySettingsSchema,
  wallpaper: WallpaperSettingsSchema,
  reminders: ReminderSettingsSchema,
  care: CareSettingsSchema,
  sound: SoundSettingsSchema,
  companion: CompanionSettingsSchema,
  generation: GenerationSettingsSchema,
  performance: PerformanceSettingsSchema,
  history: HistorySettingsSchema,
  speech: SpeechSettingsSchema,
})
export type Settings = z.infer<typeof SettingsSchema>
export type SettingsSection = keyof Settings

export const SETTINGS_SECTIONS: readonly SettingsSection[] = ['display', 'startup', 'appearance', 'notices', 'activity', 'wallpaper', 'reminders', 'care', 'sound', 'companion', 'generation', 'performance', 'history', 'speech']

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  display: { petVisible: true, interaction: 'interactive', alwaysOnTop: true, desktopOnly: false },
  startup: { launchAtLogin: false, startHidden: false },
  appearance: { theme: 'system' },
  notices: { trayHintShown: false },
  activity: { autonomous: true, sleepWhenAway: true, awayMinutes: 5, pauseInFullscreen: true, quietHours: null },
  wallpaper: { enabled: false, interactive: true, pauseOnBattery: true },
  reminders: {
    enabled: true,
    bubbles: true,
    systemNotifications: true,
    snoozeMinutes: 10,
    holdWhenFocused: true,
    showMissed: true,
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakEvery: 4,
    autoContinue: false,
  },
  care: { mode: 'off' },
  sound: { enabled: true, volume: 0.6, muteInQuietHours: true, muteWhenFocused: true, messageChime: false },
  companion: DEFAULT_COMPANION_SETTINGS,
  generation: DEFAULT_GENERATION_SETTINGS,
  performance: DEFAULT_PERFORMANCE_SETTINGS,
  history: DEFAULT_HISTORY_SETTINGS,
  speech: DEFAULT_SPEECH_SETTINGS,
})

export const SettingsPatchSchema = z
  .object({
    display: DisplaySettingsSchema.partial().strict().optional(),
    startup: StartupSettingsSchema.partial().strict().optional(),
    appearance: AppearanceSettingsSchema.partial().strict().optional(),
    notices: NoticeSettingsSchema.partial().strict().optional(),
    activity: ActivitySettingsSchema.partial().strict().optional(),
    wallpaper: WallpaperSettingsSchema.partial().strict().optional(),
    reminders: ReminderSettingsSchema.partial().strict().optional(),
    care: CareSettingsSchema.partial().strict().optional(),
    sound: SoundSettingsSchema.partial().strict().optional(),
    companion: CompanionSettingsSchema.partial().strict().optional(),
    generation: GenerationSettingsSchema.partial().strict().optional(),
    performance: PerformanceSettingsSchema.partial().strict().optional(),
    history: HistorySettingsSchema.partial().strict().optional(),
    speech: SpeechSettingsSchema.partial().strict().optional(),
  })
  .strict()
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>

const SECTION_SCHEMAS = {
  display: DisplaySettingsSchema,
  startup: StartupSettingsSchema,
  appearance: AppearanceSettingsSchema,
  notices: NoticeSettingsSchema,
  activity: ActivitySettingsSchema,
  wallpaper: WallpaperSettingsSchema,
  reminders: ReminderSettingsSchema,
  care: CareSettingsSchema,
  sound: SoundSettingsSchema,
  companion: CompanionSettingsSchema,
  generation: GenerationSettingsSchema,
  performance: PerformanceSettingsSchema,
  history: HistorySettingsSchema,
  speech: SpeechSettingsSchema,
} as const

/**
 * Parse one stored settings section. Unknown keys are dropped, missing keys take defaults,
 * and an unreadable section falls back to defaults instead of breaking startup.
 */
export function parseStoredSection<K extends SettingsSection>(key: K, raw: unknown): Settings[K] {
  const base = DEFAULT_SETTINGS[key]
  const merged = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...base, ...(raw as object) } : { ...base }
  const result = SECTION_SCHEMAS[key].safeParse(merged)
  if (result.success) return result.data as Settings[K]
  // Keep the valid fields one by one so a single bad value doesn't reset the whole section.
  const out: Record<string, unknown> = { ...base }
  const shape = SECTION_SCHEMAS[key].shape as Record<string, z.ZodType>
  for (const [field, schema] of Object.entries(shape)) {
    const value = (merged as Record<string, unknown>)[field]
    if (schema.safeParse(value).success) out[field] = value
  }
  return out as Settings[K]
}

/** Apply a validated patch on top of current settings, returning a new object. */
export function applySettingsPatch(current: Settings, patch: SettingsPatch): Settings {
  const next: Settings = {
    display: { ...current.display, ...patch.display },
    startup: { ...current.startup, ...patch.startup },
    appearance: { ...current.appearance, ...patch.appearance },
    notices: { ...current.notices, ...patch.notices },
    activity: { ...current.activity, ...patch.activity },
    wallpaper: { ...current.wallpaper, ...patch.wallpaper },
    reminders: { ...current.reminders, ...patch.reminders },
    care: { ...current.care, ...patch.care },
    sound: { ...current.sound, ...patch.sound },
    companion: { ...current.companion, ...patch.companion },
    generation: { ...current.generation, ...patch.generation },
    performance: { ...current.performance, ...patch.performance },
    history: { ...current.history, ...patch.history },
    speech: { ...current.speech, ...patch.speech },
  }
  return SettingsSchema.parse(next)
}
