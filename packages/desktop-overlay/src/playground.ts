import type { Point, Rect } from '@mypet/shared-types'

/**
 * Toys the pets can chase on the desktop. Every toy is drawn by MyPet itself (no images), lives on
 * one display, and moves only inside that display's work area along the pets' ground line. This file
 * is the motion only (no Electron), so it can be tested.
 */
export const PLAY_KINDS = ['laser', 'ball', 'feather', 'mouse', 'butterfly'] as const
export type PlayKind = (typeof PLAY_KINDS)[number]

export const PLAY_LABELS: Record<PlayKind, string> = {
  laser: 'Laser pointer',
  ball: 'Ball',
  feather: 'Feather toy',
  mouse: 'Toy mouse',
  butterfly: 'Butterfly',
}

/** The size of each toy's window (square), in px. */
export const PLAY_SIZES: Record<PlayKind, number> = { laser: 30, ball: 44, feather: 60, mouse: 52, butterfly: 56 }

/** How long a toy stays out before it's put away by itself. The laser tires sooner. */
export const PLAY_LIMIT_MS: Record<PlayKind, number> = { laser: 2 * 60_000, ball: 10 * 60_000, feather: 10 * 60_000, mouse: 10 * 60_000, butterfly: 10 * 60_000 }

export interface PlayState {
  kind: PlayKind
  displayKey: string
  area: Rect
  /** The y of the floor the pets stand on (the toy rests on it). */
  ground: number
  /** Centre of the toy. */
  x: number
  y: number
  vx: number
  /** Where it's heading (laser, mouse, feather, butterfly). */
  target: number
  /** It holds still until then (Date.now()). */
  restUntil: number
  started: number
  /** Butterfly flight phase. */
  phase: number
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

function xRange(s: Pick<PlayState, 'kind' | 'area'>): { min: number; max: number } {
  const half = PLAY_SIZES[s.kind] / 2
  return { min: s.area.x + half, max: Math.max(s.area.x + half, s.area.x + s.area.width - half) }
}

/** The floor the toy sits on: never below the work area, never above its top. */
function groundY(s: Pick<PlayState, 'kind' | 'area' | 'ground'>): number {
  const half = PLAY_SIZES[s.kind] / 2
  return clamp(s.ground - half, s.area.y + half, s.area.y + s.area.height - half)
}

/** Put a new toy out next to a pet (`near` is the pet's centre x), on the pet's floor. */
export function startPlay(kind: PlayKind, displayKey: string, area: Rect, ground: number, near: number, now: number, rng: () => number): PlayState {
  const base = { kind, area, ground }
  const r = xRange(base)
  const side = rng() < 0.5 ? -1 : 1
  let x = clamp(near + side * (140 + rng() * 120), r.min, r.max)
  if (Math.abs(x - near) < 80) x = clamp(near - side * (140 + rng() * 120), r.min, r.max)
  const s: PlayState = { ...base, displayKey, x, y: groundY(base), vx: 0, target: x, restUntil: now + 600, started: now, phase: rng() * Math.PI * 2 }
  if (kind === 'butterfly') s.y = groundY(base) - 120
  return s
}

/** Pick somewhere new to go (laser, mouse, feather, butterfly). */
function newTarget(s: PlayState, rng: () => number, away?: number): number {
  const r = xRange(s)
  const span = r.max - r.min
  if (away !== undefined) {
    // Run away from a pet: to the far side, at least a fair distance.
    const dir = s.x >= away ? 1 : -1
    const dist = 200 + rng() * Math.min(500, span / 2)
    const t = clamp(s.x + dir * dist, r.min, r.max)
    // Cornered against the edge of the display: dash past the pet instead.
    return Math.abs(t - s.x) >= 80 ? t : clamp(s.x - dir * dist, r.min, r.max)
  }
  const jump = s.kind === 'laser' ? 120 + rng() * Math.min(700, span * 0.6) : 80 + rng() * Math.min(400, span * 0.4)
  const dir = rng() < 0.5 ? -1 : 1
  const t = s.x + dir * jump
  return t > r.max || t < r.min ? clamp(s.x - dir * jump, r.min, r.max) : t
}

const SPEED: Record<PlayKind, number> = { laser: 900, ball: 0, feather: 160, mouse: 380, butterfly: 90 }

/** Move the toy on by `dtMs`. Returns the same object, changed. */
export function stepPlay(s: PlayState, dtMs: number, now: number, rng: () => number): PlayState {
  const dt = Math.min(100, Math.max(0, dtMs)) / 1000
  const r = xRange(s)
  const floor = groundY(s)
  if (s.kind === 'ball') {
    // Rolls when kicked, slows down, bounces off the display's edges.
    s.x += s.vx * dt
    s.vx *= Math.pow(0.35, dt)
    if (Math.abs(s.vx) < 8) s.vx = 0
    if (s.x < r.min) ((s.x = r.min), (s.vx = Math.abs(s.vx) * 0.6))
    if (s.x > r.max) ((s.x = r.max), (s.vx = -Math.abs(s.vx) * 0.6))
    s.y = floor
    return s
  }
  if (s.kind === 'butterfly') {
    // Floats about above the floor, never lower than a pet's head height nor off the display.
    s.phase += dt * 2.2
    const top = s.area.y + PLAY_SIZES.butterfly / 2
    s.y = clamp(floor - 110 - Math.sin(s.phase) * 45 - Math.sin(s.phase * 2.7) * 15, top, floor - 40)
  } else {
    s.y = s.kind === 'feather' ? floor - 6 - Math.abs(Math.sin(now / 260)) * 10 : floor
  }
  if (now < s.restUntil) return s
  const step = SPEED[s.kind] * dt
  const d = s.target - s.x
  if (Math.abs(d) <= step) {
    s.x = s.target
    s.vx = 0
    // Laser dots pause briefly, a toy mouse stops to sniff, the feather dangles, the butterfly drifts on.
    const rest = s.kind === 'laser' ? 250 + rng() * 900 : s.kind === 'mouse' ? 500 + rng() * 1500 : s.kind === 'feather' ? 1500 + rng() * 2500 : 0
    s.restUntil = now + rest
    s.target = newTarget(s, rng)
  } else {
    s.vx = Math.sign(d) * SPEED[s.kind]
    s.x += Math.sign(d) * step
  }
  s.x = clamp(s.x, r.min, r.max)
  return s
}

/** A pet (centre x) reached the toy: the ball is batted away, the mouse runs, the laser jumps, the butterfly flutters off. */
export function touchPlay(s: PlayState, petX: number, now: number, rng: () => number): PlayState {
  const dir = s.x >= petX ? 1 : -1
  if (s.kind === 'ball') s.vx = dir * (350 + rng() * 450)
  else {
    s.target = newTarget(s, rng, petX)
    s.restUntil = now + (s.kind === 'laser' ? 150 : s.kind === 'feather' ? 700 : 0)
  }
  return s
}

/** Is a pet (window bounds) close enough to touch the toy? */
export function touchesPlay(s: PlayState, pet: Rect): boolean {
  const half = PLAY_SIZES[s.kind] / 2
  return s.x + half >= pet.x - 6 && s.x - half <= pet.x + pet.width + 6
}

/** The toy window's bounds for this state. */
export function playBounds(s: PlayState): Rect {
  const size = PLAY_SIZES[s.kind]
  return { x: Math.round(s.x - size / 2), y: Math.round(s.y - size / 2), width: size, height: size }
}

export function playExpired(s: PlayState, now: number): boolean {
  return now - s.started > PLAY_LIMIT_MS[s.kind]
}

export function playCentre(s: PlayState): Point {
  return { x: s.x, y: s.y }
}
