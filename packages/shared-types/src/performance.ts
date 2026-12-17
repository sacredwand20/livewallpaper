import { z } from 'zod'

export const PerformancePresetSchema = z.enum(['low', 'balanced', 'high'])
export type PerformancePreset = z.infer<typeof PerformancePresetSchema>

export const PerformanceSettingsSchema = z.object({
  /** How smooth pets and wallpapers look against how much of the computer they use. */
  preset: PerformancePresetSchema,
  /** Use Low while the computer runs on battery. */
  batterySaver: z.boolean(),
})
export type PerformanceSettings = z.infer<typeof PerformanceSettingsSchema>

export const DEFAULT_PERFORMANCE_SETTINGS: PerformanceSettings = { preset: 'balanced', batterySaver: true }

/** What a preset changes in the pet and wallpaper windows. */
export interface PerformanceProfile {
  preset: PerformancePreset
  /** Highest frame rate a pet window draws at (animations with fewer frames per second use their own). */
  petFps: number
  /** Decoded animation frames each pet window may keep ready, in MB. */
  cacheMB: number
  /** Frame rate of an animated wallpaper scene. */
  wallpaperFps: number
}

export const PERFORMANCE_PROFILES: Record<PerformancePreset, PerformanceProfile> = {
  low: { preset: 'low', petFps: 12, cacheMB: 64, wallpaperFps: 10 },
  balanced: { preset: 'balanced', petFps: 30, cacheMB: 192, wallpaperFps: 30 },
  high: { preset: 'high', petFps: 60, cacheMB: 384, wallpaperFps: 60 },
}

export const PERFORMANCE_LABELS: Record<PerformancePreset, { label: string; hint: string }> = {
  low: { label: 'Low', hint: 'Up to 12 frames a second and less memory. Best for older or busy computers.' },
  balanced: { label: 'Balanced', hint: 'Up to 30 frames a second. Smooth for most animations.' },
  high: { label: 'High', hint: 'Up to 60 frames a second and more memory for large animations.' },
}

/** The preset in effect: Low on battery when the battery saver is on. */
export function effectivePerformance(settings: PerformanceSettings, onBattery: boolean): PerformanceProfile {
  return PERFORMANCE_PROFILES[settings.batterySaver && onBattery ? 'low' : settings.preset]
}

/** Live use measured by Electron (app.getAppMetrics), summed per kind of process. */
export interface AppUsage {
  /** Percent of one CPU core, summed over MyPet's processes, averaged since the previous reading. */
  cpuPercent: number
  /** Working set (physical memory in use), MB, summed. */
  memoryMB: number
  processes: { type: string; count: number; cpuPercent: number; memoryMB: number }[]
  profile: PerformanceProfile
  onBattery: boolean
}
