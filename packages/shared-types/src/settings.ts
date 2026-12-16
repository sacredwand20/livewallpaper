import { z } from 'zod'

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

export const SettingsSchema = z.object({
  display: DisplaySettingsSchema,
  startup: StartupSettingsSchema,
  appearance: AppearanceSettingsSchema,
  notices: NoticeSettingsSchema,
  activity: ActivitySettingsSchema,
  wallpaper: WallpaperSettingsSchema,
})
export type Settings = z.infer<typeof SettingsSchema>
export type SettingsSection = keyof Settings

export const SETTINGS_SECTIONS: readonly SettingsSection[] = ['display', 'startup', 'appearance', 'notices', 'activity', 'wallpaper']

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  display: { petVisible: true, interaction: 'interactive', alwaysOnTop: true, desktopOnly: false },
  startup: { launchAtLogin: false, startHidden: false },
  appearance: { theme: 'system' },
  notices: { trayHintShown: false },
  activity: { autonomous: true, sleepWhenAway: true, awayMinutes: 5, pauseInFullscreen: true, quietHours: null },
  wallpaper: { enabled: false, interactive: true, pauseOnBattery: true },
})

export const SettingsPatchSchema = z
  .object({
    display: DisplaySettingsSchema.partial().strict().optional(),
    startup: StartupSettingsSchema.partial().strict().optional(),
    appearance: AppearanceSettingsSchema.partial().strict().optional(),
    notices: NoticeSettingsSchema.partial().strict().optional(),
    activity: ActivitySettingsSchema.partial().strict().optional(),
    wallpaper: WallpaperSettingsSchema.partial().strict().optional(),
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
  }
  return SettingsSchema.parse(next)
}
