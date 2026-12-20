import { PET_SCALE_MAX, PET_SCALE_MIN, type Point, type Rect, type Size } from '@mypet/shared-types'

/**
 * Pure geometry for the transparent pet window. All values are in Electron DIPs
 * (device-independent pixels), the same units as screen.getAllDisplays().
 *
 * The pet's "anchor" is the middle of its feet: the bottom-centre of the window.
 * Positions are stored as the anchor's place inside a display's work area
 * (the screen minus the taskbar), normalised to 0..1, so they survive resolution
 * and scaling changes.
 */

export interface DisplayLike {
  key: string
  primary: boolean
  bounds: Rect
  workArea: Rect
}

/** Pet height at 100% size. */
export const BASE_PET_HEIGHT = 180
/** Transparent room around the pet inside its window (top and sides only; feet touch the bottom). */
export const PET_WINDOW_MARGIN = 12
/** Very wide or very tall images are limited to this aspect ratio. */
export const MAX_PET_ASPECT = 3
/** Default spot: towards the right, standing on the taskbar. */
export const DEFAULT_X_NORM = 0.82
export const DEFAULT_Y_NORM = 1

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1
  return clamp(scale, PET_SCALE_MIN, PET_SCALE_MAX)
}

/** Size the pet is drawn at for a given image and scale. */
export function petSize(image: Size, scale: number, baseHeight = BASE_PET_HEIGHT): Size {
  const rawAspect = image.width > 0 && image.height > 0 ? image.width / image.height : 1
  const aspect = clamp(rawAspect, 1 / MAX_PET_ASPECT, MAX_PET_ASPECT)
  const height = Math.round(baseHeight * clampScale(scale))
  return { width: Math.max(1, Math.round(height * aspect)), height: Math.max(1, height) }
}

/** Window size needed to hold the pet plus its transparent margin. */
export function windowSizeForPet(pet: Size, margin = PET_WINDOW_MARGIN): Size {
  return { width: pet.width + margin * 2, height: pet.height + margin }
}

export function rectFromAnchor(anchor: Point, size: Size): Rect {
  return {
    x: Math.round(anchor.x - size.width / 2),
    y: Math.round(anchor.y - size.height),
    width: size.width,
    height: size.height,
  }
}

export function anchorOfRect(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height }
}

/** Keep a rectangle fully inside an area. Oversized rectangles align to the area's top-left. */
export function clampRectToArea(rect: Rect, area: Rect): Rect {
  const x = rect.width >= area.width ? area.x : clamp(rect.x, area.x, area.x + area.width - rect.width)
  const y = rect.height >= area.height ? area.y : clamp(rect.y, area.y, area.y + area.height - rect.height)
  return { x: Math.round(x), y: Math.round(y), width: rect.width, height: rect.height }
}

export function anchorFromNormalized(area: Rect, xNorm: number, yNorm: number): Point {
  return {
    x: area.x + clamp(Number.isFinite(xNorm) ? xNorm : DEFAULT_X_NORM, 0, 1) * area.width,
    y: area.y + clamp(Number.isFinite(yNorm) ? yNorm : DEFAULT_Y_NORM, 0, 1) * area.height,
  }
}

export function normalizedFromAnchor(area: Rect, anchor: Point): { xNorm: number; yNorm: number } {
  const xNorm = area.width > 0 ? (anchor.x - area.x) / area.width : DEFAULT_X_NORM
  const yNorm = area.height > 0 ? (anchor.y - area.y) / area.height : DEFAULT_Y_NORM
  return { xNorm: clamp(xNorm, 0, 1), yNorm: clamp(yNorm, 0, 1) }
}

/**
 * Stable-ish key for a display. Windows can renumber display ids after a reboot,
 * so the bounds are part of the key and used as a fallback when matching.
 */
export function displayKeyOf(id: number | string, bounds: Rect): string {
  return `${id}@${bounds.x},${bounds.y},${bounds.width}x${bounds.height}`
}

/** Find the display a saved key refers to: exact key, then same bounds, then same id, then primary. */
export function resolveDisplay<D extends DisplayLike>(displays: readonly D[], key: string | null | undefined): D {
  if (displays.length === 0) throw new Error('No displays available')
  if (key) {
    const exact = displays.find((d) => d.key === key)
    if (exact) return exact
    const [id, geometry] = key.split('@')
    if (geometry) {
      const sameBounds = displays.find((d) => d.key.split('@')[1] === geometry)
      if (sameBounds) return sameBounds
    }
    if (id) {
      const sameId = displays.find((d) => d.key.split('@')[0] === id)
      if (sameId) return sameId
    }
  }
  return displays.find((d) => d.primary) ?? (displays[0] as D)
}

function distanceToRect(p: Point, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width))
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height))
  return Math.hypot(dx, dy)
}

/** Display containing a point, or the nearest one when the point is off-screen. */
export function displayNearestPoint<D extends DisplayLike>(displays: readonly D[], p: Point): D {
  if (displays.length === 0) throw new Error('No displays available')
  let best = displays[0] as D
  let bestDistance = Number.POSITIVE_INFINITY
  for (const d of displays) {
    const dist = distanceToRect(p, d.bounds)
    if (dist < bestDistance) {
      best = d
      bestDistance = dist
    }
  }
  return best
}

/** Where the pet window goes for a saved placement. */
export function placePetWindow(display: DisplayLike, xNorm: number, yNorm: number, size: Size): Rect {
  const anchor = anchorFromNormalized(display.workArea, xNorm, yNorm)
  return clampRectToArea(rectFromAnchor(anchor, size), display.workArea)
}

/** Resize while keeping the feet in place, then keep the window inside the work area. */
export function resizeKeepingAnchor(current: Rect, size: Size, area: Rect): Rect {
  return clampRectToArea(rectFromAnchor(anchorOfRect(current), size), area)
}

/** Window position while dragging: cursor minus where the pet was grabbed, kept inside the work area. */
export function dragPosition(cursor: Point, grabOffset: Point, size: Size, area: Rect): Rect {
  return clampRectToArea(
    { x: cursor.x - grabOffset.x, y: cursor.y - grabOffset.y, width: size.width, height: size.height },
    area,
  )
}

/** One step of Ctrl+wheel resizing (about 10%), rounded to 5% steps. */
export function stepScale(scale: number, direction: 1 | -1): number {
  const next = direction > 0 ? scale * 1.1 : scale / 1.1
  return clampScale(Math.round(next * 20) / 20)
}
