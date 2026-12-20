import { z } from 'zod'
import { PET_NAME_MAX } from './limits'

export const SPECIES = ['cat', 'dog', 'rabbit', 'guinea-pig', 'bird', 'other'] as const
export const SEXES = ['female', 'male', 'unknown'] as const
export const PERSONALITIES = ['playful', 'calm', 'sleepy', 'curious', 'affectionate', 'independent'] as const
export const RESTING_SPOTS = ['taskbar', 'left', 'right', 'anywhere'] as const
export const FACINGS = ['left', 'right', 'front'] as const
/** How a pet that only has photos moves: a still picture, or gentle simulated breathing. */
export const PHOTO_MOTIONS = ['static', 'breathing', 'lively'] as const

/**
 * Behaviours the animation engine knows. A pet can do a behaviour only when one of its own
 * photos (pose) or animations is assigned to it; another animal's artwork is never used.
 */
export const BEHAVIORS = [
  'idle',
  'walk',
  'run',
  'sit',
  'lie',
  'sleep',
  'wake',
  'stretch',
  'look',
  'groom',
  'scratch',
  'eat',
  'drink',
  'play',
  'wag',
  'roll',
  'jump',
  'petted',
  'held',
] as const

export type Species = (typeof SPECIES)[number]
export type Sex = (typeof SEXES)[number]
export type Personality = (typeof PERSONALITIES)[number]
export type RestingSpot = (typeof RESTING_SPOTS)[number]
export type Facing = (typeof FACINGS)[number]
export type PhotoMotion = (typeof PHOTO_MOTIONS)[number]
export type Behavior = (typeof BEHAVIORS)[number]

export const BEHAVIOR_LABELS: Readonly<Record<Behavior, string>> = {
  idle: 'Idle / standing',
  walk: 'Walking',
  run: 'Running',
  sit: 'Sitting',
  lie: 'Lying down',
  sleep: 'Sleeping',
  wake: 'Waking up',
  stretch: 'Stretching',
  look: 'Looking around',
  groom: 'Grooming',
  scratch: 'Scratching',
  eat: 'Eating',
  drink: 'Drinking',
  play: 'Playing',
  wag: 'Tail wagging',
  roll: 'Rolling over',
  jump: 'Jumping',
  petted: 'Being petted',
  held: 'Being picked up',
}

export const PERSONALITY_LABELS: Readonly<Record<Personality, { label: string; hint: string }>> = {
  playful: { label: 'Playful', hint: 'Moves and plays often' },
  calm: { label: 'Calm', hint: 'Relaxed, moves now and then' },
  sleepy: { label: 'Sleepy', hint: 'Naps a lot' },
  curious: { label: 'Curious', hint: 'Explores and looks around' },
  affectionate: { label: 'Affectionate', hint: 'Stays near your mouse' },
  independent: { label: 'Independent', hint: 'Does its own thing' },
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s)) && s >= '1980-01-01' && s <= '2100-12-31', 'Invalid date')

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))
    .nullable()

export const PetProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Give your pet a name.').max(PET_NAME_MAX),
    species: z.enum(SPECIES),
    breed: optionalText(60),
    sex: z.enum(SEXES).nullable(),
    birthday: isoDate.nullable(),
    ageNote: optionalText(40),
    personality: z.enum(PERSONALITIES),
    activityLevel: z.number().int().min(1).max(5),
    restingSpot: z.enum(RESTING_SPOTS),
    notes: optionalText(500),
  })
  .strict()
export type PetProfile = z.infer<typeof PetProfileSchema>
export type PetProfileInput = z.input<typeof PetProfileSchema>

export const PetProfilePatchSchema = PetProfileSchema.partial().strict()
export type PetProfilePatch = z.infer<typeof PetProfilePatchSchema>

export const DEFAULT_PROFILE: Readonly<Omit<PetProfile, 'name'>> = Object.freeze({
  species: 'cat',
  breed: null,
  sex: null,
  birthday: null,
  ageNote: null,
  personality: 'calm',
  activityLevel: 3,
  restingSpot: 'taskbar',
  notes: null,
})

/** A time of day, "HH:MM" (24-hour clock). */
export const TimeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30.')
export const MAX_MEALTIMES = 4
export const MAX_FAVORITES = 5

/** Moments a pet can have its own sound for. */
export const SOUND_EVENTS = ['petted', 'eat', 'drink', 'play', 'talk', 'sleep', 'wake', 'jump'] as const
export type SoundEvent = (typeof SOUND_EVENTS)[number]
export const SOUND_EVENT_LABELS: Record<SoundEvent, string> = {
  petted: 'Being petted',
  eat: 'Eating',
  drink: 'Drinking',
  play: 'Playing',
  talk: 'Saying something',
  sleep: 'Falling asleep',
  wake: 'Waking up',
  jump: 'Jumping',
}
export const MAX_SOUND_BYTES = 10 * 1024 * 1024
export const WALK_SPEED_MIN = 0.25
export const WALK_SPEED_MAX = 3

/** Per-pet behaviour preferences (stored as JSON on the pet). */
export const PetBehaviorSettingsSchema = z.object({
  photoMotion: z.enum(PHOTO_MOTIONS),
  /** Mirror the pet when it turns to walk the other way. */
  allowMirror: z.boolean(),
  /** Walk around on its own (only when it has a walking animation or the user allows gliding). */
  roam: z.boolean(),
  /** A photo-only pet may glide across the screen (clearly not real walking). */
  glideWhenNoWalk: z.boolean(),
  followMouse: z.boolean(),
  reactToMouse: z.boolean(),
  /** How fast the pet moves across the screen while walking (1 = normal), to match its steps. */
  walkSpeed: z.number().min(WALK_SPEED_MIN).max(WALK_SPEED_MAX),
  /** When the pet mostly sleeps (if it has sleeping artwork). Null: no bedtime. */
  bedtime: z.object({ from: TimeOfDaySchema, to: TimeOfDaySchema }).strict().nullable(),
  /** When the pet likes to eat and drink (if it has artwork for that). */
  mealtimes: z.array(TimeOfDaySchema).max(MAX_MEALTIMES),
  /** Follow a daily routine (bedtime, mealtimes, livelier days, calmer evenings). Off: the same all day. */
  routines: z.boolean(),
  /** Things the pet does more often (only those it has its own artwork for). */
  favorites: z.array(z.enum(BEHAVIORS)).max(MAX_FAVORITES),
  /** The pet's own sounds (media ids) for moments like being petted or eating. */
  sounds: z.partialRecord(z.enum(SOUND_EVENTS), z.uuid()),
  /** No sounds from this pet. */
  muted: z.boolean(),
})
export type PetBehaviorSettings = z.infer<typeof PetBehaviorSettingsSchema>
export const DEFAULT_PET_BEHAVIOR: Readonly<PetBehaviorSettings> = Object.freeze({
  photoMotion: 'breathing',
  allowMirror: true,
  roam: true,
  glideWhenNoWalk: false,
  followMouse: false,
  reactToMouse: true,
  walkSpeed: 1,
  bedtime: { from: '23:00', to: '07:00' },
  mealtimes: ['08:00', '18:00'],
  routines: true,
  favorites: [],
  sounds: {},
  muted: false,
})
export const PetBehaviorPatchSchema = PetBehaviorSettingsSchema.partial().strict()

export type AssetStatus = 'pending' | 'ready' | 'failed'
export type AssetKind = 'pose' | 'animation'
export type LoopMode = 'loop' | 'pingpong' | 'once'
export const LOOP_MODES = ['loop', 'pingpong', 'once'] as const

/** One region found in a photo (e.g. one of two animals). */
export interface PhotoComponent {
  id: number
  x: number
  y: number
  width: number
  height: number
  area: number
}

export interface PoseInfo {
  id: string
  petId: string
  label: Behavior | null
  facing: Facing
  status: AssetStatus
  error: string | null
  isMain: boolean
  isProfile: boolean
  cutoutUrl: string | null
  thumbUrl: string | null
  sourceUrl: string | null
  maskUrl: string | null
  maskAutoUrl: string | null
  /** The upright original photo (for cropping), when the browser can display it. */
  originalUrl: string | null
  originalName: string | null
  /** Part of the upright original that is used (fractions 0..1), or null for the whole photo. */
  crop: { x: number; y: number; width: number; height: number } | null
  cutoutWidth: number
  cutoutHeight: number
  sourceWidth: number
  sourceHeight: number
  softness: number
  edgeShift: number
  keep: number[] | null
  components: PhotoComponent[]
  scale: number
  createdAt: string
}

export interface AnimationInfo {
  id: string
  petId: string
  mediaId: string | null
  /** Short description of where it came from, e.g. "clip.mp4, 2.0–5.5 s". */
  origin: string | null
  /** Settings it was made with (videos), so it can be made again with changes. */
  request: VideoAnimationRequest | null
  name: string
  source: 'video' | 'import' | 'generated'
  status: AssetStatus
  error: string | null
  approved: boolean
  frameCount: number
  fps: number
  width: number
  height: number
  anchorX: number
  groundY: number
  speed: number
  scale: number
  groundOffset: number
  trimStart: number
  trimEnd: number
  loopMode: LoopMode
  facing: Facing
  thumbUrl: string | null
  frameUrls: string[]
  createdAt: string
}

export interface MediaInfo {
  id: string
  kind: 'photo' | 'video' | 'animation' | 'sound'
  originalName: string
  bytes: number
  url: string | null
  durationMs: number | null
  width: number | null
  height: number | null
  /** Videos: frames per second reported by the file. */
  fps: number | null
  /** Videos: preview images along the clip, made by the worker (always viewable). */
  thumbs: { time: number; url: string }[]
  /** Videos: whether the preview images are made yet. */
  thumbsStatus: 'pending' | 'ready' | 'failed' | null
  /** Videos: whether the app's built-in player may be able to show this file (otherwise use the preview images). */
  playable: boolean
  /** How many animations were made from this file. */
  usedBy: number
  createdAt: string
}

/** Honest label for how lifelike a pet's movement is. */
export type VisualKind = 'sample' | 'static-photo' | 'simulated-photo' | 'video' | 'ai-generated'

export const VISUAL_KIND_LABELS: Readonly<Record<VisualKind, { label: string; hint: string }>> = {
  sample: { label: 'Sample', hint: 'A bundled sample, for trying the app.' },
  'static-photo': { label: 'Still photo', hint: 'Your photo, shown still.' },
  'simulated-photo': {
    label: 'Photo with simulated motion',
    hint: 'Your photo with gentle breathing and turning. It is not real walking.',
  },
  video: { label: 'Real movement from video', hint: 'Animations made from your own videos.' },
  'ai-generated': { label: 'Includes AI-generated movement', hint: 'Some animations were generated by AI and may not look exactly like your pet.' },
}

export interface BehaviorAssignment {
  kind: AssetKind
  id: string
}

export interface PetDetail {
  id: string
  name: string
  origin: 'user' | 'builtin'
  profile: PetProfile
  behavior: PetBehaviorSettings
  visualKind: VisualKind
  isActive: boolean
  isHidden: boolean
  previewUrl: string | null
  poses: PoseInfo[]
  animations: AnimationInfo[]
  media: MediaInfo[]
  behaviors: Partial<Record<Behavior, BehaviorAssignment>>
  /** Behaviours the pet has its own artwork for (assigned, or a photo labelled with it). */
  abilities: Behavior[]
  /** How it gets around: its own walking animation, gliding (simulated), or it stays in place. */
  movement: PetMovement
  createdAt: string
  updatedAt: string
}

export type PetMovement = 'walks' | 'glides' | 'stays'

/** Whether a pet can move across the screen, and how. Only its own walking animation counts as walking. */
export function movementOf(model: Pick<VisualModel, 'assets' | 'behaviors'>, settings: Pick<PetBehaviorSettings, 'roam' | 'glideWhenNoWalk'>): PetMovement {
  if (!settings.roam) return 'stays'
  const key = model.behaviors.walk
  if (key && model.assets.some((a) => a.key === key && a.kind === 'animation' && a.urls.length > 1)) return 'walks'
  return settings.glideWhenNoWalk ? 'glides' : 'stays'
}

/** Artwork the desktop window needs to draw a pet. */
export interface VisualAsset {
  key: string
  kind: AssetKind
  urls: string[]
  fps: number
  width: number
  height: number
  anchorX: number
  groundY: number
  /** On-screen height in CSS pixels at pet size 100%. */
  displayHeight: number
  facing: Facing
  loopMode: LoopMode
  speed: number
}

export interface VisualModel {
  assets: VisualAsset[]
  /** Space all assets fit in, measured from the feet (see @mypet/desktop-overlay modelBox). */
  box: { halfWidth: number; above: number; below: number }
  behaviors: Partial<Record<Behavior, string>>
  defaultAsset: string
  photoMotion: PhotoMotion
  allowMirror: boolean
}

export const PoseMetaSchema = z
  .object({
    label: z.enum(BEHAVIORS).nullable().optional(),
    facing: z.enum(FACINGS).optional(),
    scale: z.number().min(0.2).max(5).optional(),
  })
  .strict()
export type PoseMeta = z.infer<typeof PoseMetaSchema>

export const BehaviorAssignmentSchema = z
  .object({ kind: z.enum(['pose', 'animation']), id: z.uuid() })
  .strict()
  .nullable()

// ---- animations (P2) ---------------------------------------------------------------------------

/** Longest part of a video that can become one animation. */
export const MAX_CLIP_SECONDS = 20
export const MIN_CLIP_SECONDS = 0.3
export const MAX_ANIMATION_FRAMES = 240
/** Total size of frames decoded in the app and sent for import. */
export const MAX_FRAME_DATA_BYTES = 300 * 1024 * 1024
export const ANIMATION_IMPORT_KINDS = ['animated', 'spritesheet', 'frames'] as const
export type AnimationImportKind = (typeof ANIMATION_IMPORT_KINDS)[number]

const animationName = z.string().trim().min(1, 'Give the animation a name.').max(60)

export const VideoAnimationRequestSchema = z
  .object({
    mediaId: z.uuid(),
    name: animationName,
    /** Seconds into the video. */
    start: z.number().min(0).max(600),
    end: z.number().min(0).max(600),
    fps: z.number().int().min(4).max(30),
    /** Where the pet is in the first frame (0..1), when there is more than one animal. */
    subject: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict().nullable(),
    stabilize: z.boolean(),
    lockGround: z.boolean(),
    autoLoop: z.boolean(),
  })
  .strict()
  .refine((r) => r.end - r.start >= MIN_CLIP_SECONDS - 1e-6 && r.end - r.start <= MAX_CLIP_SECONDS + 1e-6, {
    message: `Choose a part between ${MIN_CLIP_SECONDS} and ${MAX_CLIP_SECONDS} seconds long.`,
  })
export type VideoAnimationRequest = z.infer<typeof VideoAnimationRequestSchema>

export const AnimationImportRequestSchema = z
  .object({
    kind: z.enum(ANIMATION_IMPORT_KINDS),
    paths: z.array(z.string().min(1).max(4096)).min(1).max(MAX_ANIMATION_FRAMES),
    name: animationName,
    fps: z.number().min(1).max(60).nullable(),
    columns: z.number().int().min(1).max(64).optional(),
    rows: z.number().int().min(1).max(64).optional(),
    frameCount: z.number().int().min(1).max(MAX_ANIMATION_FRAMES).optional(),
    removeBackground: z.boolean(),
  })
  .strict()
export type AnimationImportRequest = z.infer<typeof AnimationImportRequestSchema>

/** Frames decoded in the app (transparent WebM), as PNG files. */
export const FrameDataImportSchema = z
  .object({
    name: animationName,
    fps: z.number().min(1).max(60),
    frames: z
      .array(z.instanceof(Uint8Array).refine((b) => b.byteLength > 8 && b.byteLength <= 8 * 1024 * 1024, 'Frame too large'))
      .min(2)
      .max(MAX_ANIMATION_FRAMES)
      .refine((frames) => frames.reduce((n, f) => n + f.byteLength, 0) <= MAX_FRAME_DATA_BYTES, 'The frames are too large in total.'),
    /** Where the frames came from, for the animation's description (e.g. the file name). */
    originName: z.string().trim().max(200).nullable(),
  })
  .strict()
export type FrameDataImport = z.infer<typeof FrameDataImportSchema>

export const AnimationPatchSchema = z
  .object({
    name: animationName.optional(),
    speed: z.number().min(0.25).max(3).optional(),
    scale: z.number().min(0.2).max(5).optional(),
    groundOffset: z.number().min(-200).max(200).optional(),
    trimStart: z.number().int().min(0).max(MAX_ANIMATION_FRAMES - 1).optional(),
    trimEnd: z.number().int().min(0).max(MAX_ANIMATION_FRAMES).optional(),
    loopMode: z.enum(LOOP_MODES).optional(),
    facing: z.enum(FACINGS).optional(),
    approved: z.boolean().optional(),
  })
  .strict()
export type AnimationPatch = z.infer<typeof AnimationPatchSchema>
