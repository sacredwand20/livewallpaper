import type { PerformanceProfile } from './performance'
import { z } from 'zod'
import type { Behavior, VisualModel } from './pets'
import type { Rect } from './types'

/**
 * Live wallpapers. On Windows a wallpaper window is placed in the desktop's wallpaper layer, under
 * the desktop icons, with the desktop helper. Elsewhere (and before it's turned on) it can only be
 * previewed in an ordinary window, and the app says so: a window is never presented as a wallpaper.
 */

export const WALLPAPER_KINDS = ['environment', 'image', 'video', 'color'] as const
export type WallpaperKind = (typeof WALLPAPER_KINDS)[number]

/** Built-in scenes, drawn by the app itself (no third-party artwork). */
export const ENVIRONMENTS = [
  { id: 'meadow', name: 'Sunny meadow', description: 'Blue sky, drifting clouds and swaying grass.', ground: 0.86 },
  { id: 'night', name: 'Starry night', description: 'Twinkling stars, a moon and fireflies.', ground: 0.88 },
  { id: 'beach', name: 'Beach', description: 'Gentle waves rolling onto the sand.', ground: 0.9 },
  { id: 'snow', name: 'Snowy day', description: 'Soft snow falling on a quiet hill.', ground: 0.88 },
  { id: 'room', name: 'Cosy room', description: 'A warm room with a window and a rug.', ground: 0.9 },
] as const
export type EnvironmentId = (typeof ENVIRONMENTS)[number]['id']
export const EnvironmentIdSchema = z.enum(ENVIRONMENTS.map((e) => e.id) as [EnvironmentId, ...EnvironmentId[]])

export const WallpaperFitSchema = z.enum(['cover', 'contain'])
export type WallpaperFit = z.infer<typeof WallpaperFitSchema>

export const MAX_WALLPAPER_PETS = 5
export const MAX_WALLPAPER_FILE_BYTES = 1024 * 1024 * 1024
export const WALLPAPER_IMAGE_TYPES = ['.jpg', '.jpeg', '.png', '.webp', '.gif'] as const
export const WALLPAPER_VIDEO_TYPES = ['.mp4', '.webm', '.m4v'] as const

const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export interface WallpaperProfile {
  id: string
  name: string
  kind: WallpaperKind
  environment: EnvironmentId | null
  /** Asset URL of the picture or video (a copy kept in the app's data folder). */
  fileUrl: string | null
  /** The copy's file name, for display only. */
  fileName: string | null
  /** A gif, animated webp or video. */
  animated: boolean
  color: string
  fit: WallpaperFit
  /** Pets that live in this wallpaper (their own artwork only). */
  petIds: string[]
  petScale: number
  createdAt: string
  updatedAt: string
}

export const WallpaperCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    kind: z.enum(['environment', 'color']),
    environment: EnvironmentIdSchema.nullable().optional(),
    color: ColorSchema.optional(),
  })
  .strict()
export type WallpaperCreate = z.infer<typeof WallpaperCreateSchema>

export const WallpaperPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    environment: EnvironmentIdSchema.optional(),
    color: ColorSchema.optional(),
    fit: WallpaperFitSchema.optional(),
    petIds: z.array(z.uuid()).max(MAX_WALLPAPER_PETS).optional(),
    petScale: z.number().min(0.5).max(2).optional(),
  })
  .strict()
export type WallpaperPatch = z.infer<typeof WallpaperPatchSchema>

export const WallpaperAssignSchema = z.object({ displayKey: z.string().min(1).max(200), profileId: z.uuid().nullable() }).strict()

/** How the live wallpaper is doing on one display. */
export interface WallpaperDisplayState {
  key: string
  label: string
  profileId: string | null
  /** off: nothing shown. live: in the desktop's wallpaper layer. failed: Windows refused (see error). */
  state: 'off' | 'live' | 'failed'
  error: string | null
  /** Where Windows put it ("legacy" or "progman-child"), for troubleshooting. */
  layout: string | null
}

export interface WallpaperStatus {
  /** Live wallpapers need Windows and the desktop helper. */
  supported: boolean
  enabled: boolean
  displays: WallpaperDisplayState[]
  /** The Windows wallpaper picture saved before MyPet changed it (file name only). */
  original: { saved: boolean; fileName: string | null; savedAt: string | null }
  /** MyPet set a picture as the Windows wallpaper and it hasn't been restored yet. */
  changedWindowsWallpaper: boolean
  paused: boolean
  previewOpen: boolean
}

// ---- the wallpaper page ------------------------------------------------------------------------

export interface WallpaperScene {
  kind: WallpaperKind
  environment: EnvironmentId | null
  url: string | null
  color: string
  fit: WallpaperFit
  /** Where the pets stand, in CSS pixels from the top. */
  groundY: number
}

export interface WallpaperPetState {
  id: string
  name: string
  model: VisualModel
  scale: number
  /** The pet's box (like a pet window), in the wallpaper's CSS pixels. */
  rect: Rect
}

export interface WallpaperInit {
  scene: WallpaperScene
  pets: WallpaperPetState[]
  /** An ordinary window showing what the wallpaper looks like (not the real wallpaper). */
  preview: boolean
  paused: boolean
  interactive: boolean
  perf: PerformanceProfile
}

export interface WallpaperPetUpdate {
  id: string
  x?: number
  play?: { behavior: Behavior; facing?: 'left' | 'right'; once?: boolean }
  effect?: 'hearts'
  moving?: boolean
}

export interface WallpaperUpdate {
  scene?: WallpaperScene
  pets?: WallpaperPetState[]
  pet?: WallpaperPetUpdate
  paused?: boolean
  interactive?: boolean
  /** The mouse over the desktop, forwarded by the main process (the wallpaper itself gets no input). */
  pointer?: { x: number; y: number; down: boolean } | null
  perf?: PerformanceProfile
}

/** Bridge for the wallpaper page. It can only report what the mouse did to its pets. */
export interface WallpaperHostApi {
  init(): Promise<WallpaperInit>
  ready(): void
  hover(petId: string, over: boolean): void
  petted(petId: string): void
  poke(petId: string): void
  onUpdate(cb: (update: WallpaperUpdate) => void): () => void
}

export const WallpaperPetEventSchema = z.object({ petId: z.string().min(1).max(300), over: z.boolean().optional() }).strict()
