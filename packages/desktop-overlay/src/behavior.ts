import type { Behavior, Personality, PetMovement, Rect, RestingSpot } from '@mypet/shared-types'

/**
 * Pure decision logic for the behaviour engine: what a pet does next, for how long, and where it
 * walks. A pet only ever does what it has its own artwork for (`abilities`); walking across the
 * screen needs its own walking animation, or the user's permission to glide.
 */

/** Behaviours a pet may choose on its own. Reactions (petted, held) and waking up are not chosen. */
export const CHOOSABLE = ['idle', 'walk', 'run', 'sit', 'lie', 'sleep', 'stretch', 'look', 'groom', 'scratch', 'eat', 'drink', 'play', 'wag', 'roll', 'jump'] as const
export type ChoosableBehavior = (typeof CHOOSABLE)[number]

/** Behaviours played once to the end rather than looped. */
export const ONE_SHOT: ReadonlySet<Behavior> = new Set<Behavior>(['jump', 'roll', 'stretch', 'wake'])

type Group = 'idle' | 'active' | 'rest' | 'care' | 'alert' | 'food'

const BASE_WEIGHT: Record<ChoosableBehavior, number> = {
  idle: 5,
  walk: 3,
  run: 0.7,
  sit: 4,
  lie: 2.5,
  sleep: 1.5,
  stretch: 0.8,
  look: 2,
  groom: 1.2,
  scratch: 0.5,
  eat: 0.4,
  drink: 0.4,
  play: 1.2,
  wag: 1,
  roll: 0.4,
  jump: 0.6,
}

const GROUP: Record<ChoosableBehavior, Group> = {
  idle: 'idle',
  walk: 'active',
  run: 'active',
  play: 'active',
  jump: 'active',
  roll: 'active',
  sit: 'rest',
  lie: 'rest',
  sleep: 'rest',
  stretch: 'care',
  groom: 'care',
  scratch: 'care',
  look: 'alert',
  wag: 'alert',
  eat: 'food',
  drink: 'food',
}

type Multipliers = Partial<Record<Group | ChoosableBehavior, number>>

const PERSONALITY: Record<Personality, Multipliers> = {
  playful: { active: 2, rest: 0.7, alert: 1.3, play: 1.5 },
  calm: { active: 0.6, rest: 1.4, idle: 1.3 },
  sleepy: { active: 0.4, rest: 1.6, sleep: 2.5, lie: 1.5 },
  curious: { look: 2.5, walk: 1.6, alert: 1.2 },
  affectionate: { wag: 2, alert: 1.3 },
  independent: { care: 1.8, idle: 1.2, alert: 0.7 },
}

/** Activity level 1 (lazy) to 5 (very active). */
const ACTIVE_BY_LEVEL = [0.35, 0.65, 1, 1.4, 1.8]
const REST_BY_LEVEL = [1.6, 1.3, 1, 0.8, 0.6]
/** Idle, sitting and lying last longer for lazier pets. */
const CALM_LENGTH_BY_LEVEL = [1.5, 1.25, 1, 0.8, 0.65]

const level = (n: number): number => Math.min(5, Math.max(1, Math.round(n))) - 1

export type DayPart = 'morning' | 'day' | 'evening' | 'night'

export interface RoutineState {
  /** Inside the pet's bedtime. */
  bedtime: boolean
  /** Close to one of its mealtimes. */
  mealtime: boolean
  /** Part of the day, when the pet follows a routine (null: the same all day). */
  part?: DayPart | null
  /** Inside the user's quiet hours: calm only. */
  quiet?: boolean
}

/** Morning 05:00–10:59, day 11:00–16:59, evening 17:00–21:59, night 22:00–04:59. */
export function dayPartAt(minuteOfDay: number): DayPart {
  const h = Math.floor(minuteOfDay / 60) % 24
  if (h >= 5 && h < 11) return 'morning'
  if (h >= 11 && h < 17) return 'day'
  if (h >= 17 && h < 22) return 'evening'
  return 'night'
}

/** Whether a minute of the day is inside a from–to range (which may run past midnight). */
export function inRange(minuteOfDay: number, range: { from: string; to: string } | null | undefined): boolean {
  if (!range) return false
  const from = minutesOf(range.from)
  const to = minutesOf(range.to)
  if (from === null || to === null || from === to) return false
  return from < to ? minuteOfDay >= from && minuteOfDay < to : minuteOfDay >= from || minuteOfDay < to
}

const DAY_PART: Record<DayPart, Multipliers> = {
  morning: { stretch: 2.5, groom: 1.5, food: 1.3, active: 1.1 },
  day: { active: 1.25, play: 1.3, look: 1.2 },
  evening: { rest: 1.3, care: 1.4, active: 0.8 },
  night: { rest: 1.6, sleep: 2, active: 0.5 },
}

/** "HH:MM" to minutes after midnight, or null if malformed. */
export function minutesOf(time: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export interface RoutineOptions {
  /** Follow the daily routine (default true). Off: no bedtime, mealtimes or parts of the day. */
  routines?: boolean
  quietHours?: { from: string; to: string } | null
  mealWindow?: number
}

/** Where a minute of the day falls in the pet's routine. Bedtime may run past midnight. */
export function routineAt(minuteOfDay: number, bedtime: { from: string; to: string } | null, mealtimes: readonly string[], opts: RoutineOptions = {}): RoutineState {
  const quiet = inRange(minuteOfDay, opts.quietHours)
  if (opts.routines === false) return { bedtime: false, mealtime: false, part: null, quiet }
  const mealWindow = opts.mealWindow ?? 30
  const mealtime = mealtimes.some((t) => {
    const m = minutesOf(t)
    if (m === null) return false
    const d = Math.abs(minuteOfDay - m)
    return Math.min(d, 1440 - d) <= mealWindow
  })
  return { bedtime: inRange(minuteOfDay, bedtime), mealtime, part: dayPartAt(minuteOfDay), quiet }
}

export interface ChoiceInput {
  personality: Personality
  activityLevel: number
  /** Behaviours the pet has its own artwork for. */
  abilities: ReadonlySet<Behavior>
  movement: PetMovement
  routine: RoutineState
  previous: Behavior | null
  /** The pet's favourite things to do. */
  favorites?: readonly Behavior[]
}

/** Whether a pet could do a behaviour right now with its own artwork. */
export function canDo(b: Behavior, abilities: ReadonlySet<Behavior>, movement: PetMovement): boolean {
  if (b === 'idle') return true
  if (b === 'walk') return movement !== 'stays'
  if (b === 'run') return movement === 'walks' && abilities.has('run')
  return abilities.has(b)
}

/** Relative chance of each behaviour the pet can do. Behaviours it has no artwork for get no entry. */
export function behaviorWeights(input: ChoiceInput): Partial<Record<ChoosableBehavior, number>> {
  const p = PERSONALITY[input.personality] ?? {}
  const lv = level(input.activityLevel)
  const out: Partial<Record<ChoosableBehavior, number>> = {}
  for (const b of CHOOSABLE) {
    if (!canDo(b, input.abilities, input.movement)) continue
    const g = GROUP[b]
    let w = BASE_WEIGHT[b] * (p[g] ?? 1) * (p[b] ?? 1)
    if (g === 'active') w *= ACTIVE_BY_LEVEL[lv] as number
    if (g === 'rest') w *= REST_BY_LEVEL[lv] as number
    if (input.routine.bedtime) {
      if (b === 'sleep') w *= 8
      else if (b === 'lie') w *= 3
      else if (g === 'active') w *= 0.15
      else if (g === 'food') w *= 0.5
    }
    if (input.routine.mealtime) {
      if (b === 'eat') w *= 10
      if (b === 'drink') w *= 6
    }
    const part = input.routine.part ? DAY_PART[input.routine.part] : null
    if (part && !input.routine.bedtime) w *= (part[g] ?? 1) * (part[b] ?? 1)
    if (input.favorites?.includes(b)) w *= 2.5
    if (input.routine.quiet) {
      if (b === 'run') w = 0
      else if (g === 'active') w *= 0.2
      else if (g === 'alert') w *= 0.6
      else if (g === 'rest') w *= 1.5
    }
    if (input.previous === b && b !== 'idle') w *= b === 'walk' ? 0.5 : 0.35
    if (w > 0) out[b] = w
  }
  return out
}

/** Pick one behaviour in proportion to its weight. `rng` returns [0, 1). */
export function pickWeighted(weights: Partial<Record<ChoosableBehavior, number>>, rng: () => number): ChoosableBehavior {
  const entries = Object.entries(weights) as [ChoosableBehavior, number][]
  const total = entries.reduce((n, [, w]) => n + w, 0)
  if (total <= 0) return 'idle'
  let r = rng() * total
  for (const [b, w] of entries) {
    r -= w
    if (r < 0) return b
  }
  return (entries[entries.length - 1] as [ChoosableBehavior, number])[0]
}

/** The artwork a behaviour plays: a still pose, or an animation of some frames. */
export interface ClipInfo {
  kind: 'pose' | 'animation'
  frames: number
  fps: number
  speed: number
}

/** How long one pass of an animation takes, in ms (0 for a still pose). */
export function clipMs(clip: ClipInfo | null): number {
  if (!clip || clip.kind !== 'animation' || clip.frames < 2 || clip.fps <= 0 || clip.speed <= 0) return 0
  return (clip.frames / clip.fps / clip.speed) * 1000
}

const RANGES_S: Partial<Record<Behavior, [number, number]>> = {
  idle: [6, 18],
  sit: [10, 35],
  lie: [20, 60],
  sleep: [60, 240],
  look: [3, 8],
  wag: [3, 8],
}

/** How long to keep doing a behaviour (not walking, which lasts until it arrives), in ms. */
export function durationFor(b: Behavior, clip: ClipInfo | null, opts: { activityLevel: number; routine: RoutineState }, rng: () => number): number {
  const lv = level(opts.activityLevel)
  const pass = clipMs(clip)
  if (ONE_SHOT.has(b)) return pass > 0 ? Math.max(1200, Math.min(pass, 12_000)) : 2500 + rng() * 2000
  let range = RANGES_S[b]
  if (b === 'sleep' && opts.routine.bedtime) range = [300, 1200]
  if (range) {
    let ms = (range[0] + rng() * (range[1] - range[0])) * 1000
    if (b === 'idle' || b === 'sit' || b === 'lie') ms *= CALM_LENGTH_BY_LEVEL[lv] as number
    // Finish the animation's current pass instead of cutting it off.
    if (pass > 0) ms = Math.ceil(ms / pass) * pass
    return Math.round(ms)
  }
  // Short activities (grooming, eating, playing...): one to three passes, or a few seconds of a still pose.
  if (pass > 0) return Math.round(Math.min(20_000, Math.max(2500, pass * (1 + Math.floor(rng() * 3)))))
  return Math.round(4000 + rng() * 5000)
}

/** Horizontal room for the window's left edge, keeping the pet on its display and near its resting spot. */
export function walkRange(area: Rect, width: number, spot: RestingSpot): { min: number; max: number } {
  const min = area.x
  const max = Math.max(min, area.x + area.width - width)
  const span = max - min
  const side = Math.max(width * 2, span * 0.35)
  if (spot === 'left') return { min, max: Math.min(max, min + side) }
  if (spot === 'right') return { min: Math.max(min, max - side), max }
  return { min, max }
}

export interface WalkTargetOptions {
  /** Walk towards this screen x (e.g. the mouse), stopping beside it. */
  toward?: number | null
  /** Left edges of other pets on the same display, to avoid stopping on top of them. */
  avoid?: readonly number[]
  /** Shortest walk worth doing, in px. */
  minStep?: number
}

/** Where to walk to (the window's new left edge), or null if there's nowhere worth going. */
export function walkTarget(x: number, width: number, range: { min: number; max: number }, rng: () => number, opts: WalkTargetOptions = {}): number | null {
  const clamp = (v: number): number => Math.min(range.max, Math.max(range.min, v))
  const minStep = opts.minStep ?? Math.max(60, width * 0.75)
  const span = range.max - range.min
  if (opts.toward !== undefined && opts.toward !== null) {
    const centre = x + width / 2
    const t = clamp(opts.toward > centre ? opts.toward - width * 1.05 : opts.toward + width * 0.05)
    return Math.abs(t - x) >= minStep / 2 ? t : null
  }
  if (span < minStep) return null
  const avoid = opts.avoid ?? []
  let fallback: number | null = null
  for (let i = 0; i < 8; i++) {
    const dist = minStep + rng() * Math.max(0, span * 0.5 - minStep)
    let dir = rng() < 0.5 ? -1 : 1
    if (x + dir * dist < range.min || x + dir * dist > range.max) dir = -dir
    const t = clamp(x + dir * dist)
    if (Math.abs(t - x) < minStep) continue
    fallback ??= t
    if (avoid.every((o) => Math.abs(o - t) >= width * 0.8)) return t
  }
  return fallback
}

/** Move `x` towards `target` at a speed, for one time step. */
export function stepToward(x: number, target: number, pxPerSec: number, dtMs: number): { x: number; done: boolean } {
  const step = (pxPerSec * dtMs) / 1000
  const d = target - x
  if (Math.abs(d) <= step) return { x: target, done: true }
  return { x: x + Math.sign(d) * step, done: false }
}

/** Screen speed for moving, from the pet's on-screen height, so bigger pets take bigger steps. */
export function moveSpeed(petHeight: number, how: 'walk' | 'run' | 'glide', multiplier = 1): number {
  const k = how === 'run' ? 1.2 : how === 'glide' ? 0.3 : 0.45
  return Math.min(900, Math.max(20, petHeight * k * multiplier))
}

/**
 * Recognises "petting": the mouse stroking back and forth over the pet. Feed it mouse positions
 * while the mouse is over the pet; it returns true once per stroke gesture.
 */
export class StrokeDetector {
  private lastX: number | null = null
  private dir = 0
  private travel = 0
  private turns: number[] = []
  private quietUntil = 0

  constructor(private readonly opts = { windowMs: 1600, turns: 3, minTravel: 8, cooldownMs: 2500 }) {}

  feed(x: number, t: number): boolean {
    if (this.lastX === null) {
      this.lastX = x
      return false
    }
    const dx = x - this.lastX
    this.lastX = x
    if (dx === 0) return false
    const dir = Math.sign(dx)
    if (dir === this.dir) {
      this.travel += Math.abs(dx)
      return false
    }
    if (this.dir !== 0 && this.travel >= this.opts.minTravel) this.turns.push(t)
    this.dir = dir
    this.travel = Math.abs(dx)
    this.turns = this.turns.filter((s) => t - s <= this.opts.windowMs)
    if (t < this.quietUntil || this.turns.length < this.opts.turns) return false
    this.turns = []
    this.quietUntil = t + this.opts.cooldownMs
    return true
  }

  reset(): void {
    this.lastX = null
    this.dir = 0
    this.travel = 0
    this.turns = []
  }
}
