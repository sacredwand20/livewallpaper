import type { Rect, Size } from '@mypet/shared-types'

/** Geometry of one pose or animation: its pixel size, the point between the feet, and how tall it shows. */
export interface AssetGeometry {
  width: number
  height: number
  anchorX: number
  groundY: number
  /** On-screen height at pet size 100%, in CSS pixels. */
  displayHeight: number
}

/** The space every asset of a pet fits in, measured from the feet (so mirroring and switching never jump). */
export interface ModelBox {
  halfWidth: number
  above: number
  below: number
}

export const MAX_STAGE_SIDE = 1400

export function pixelScale(a: AssetGeometry): number {
  return a.height > 0 ? a.displayHeight / a.height : 1
}

export function modelBox(assets: readonly AssetGeometry[]): ModelBox {
  let halfWidth = 1
  let above = 1
  let below = 0
  for (const a of assets) {
    const k = pixelScale(a)
    halfWidth = Math.max(halfWidth, a.anchorX * k, (a.width - a.anchorX) * k)
    above = Math.max(above, a.groundY * k)
    below = Math.max(below, (a.height - a.groundY) * k)
  }
  return { halfWidth, above, below }
}

/** Size of the drawing area for a pet at a given size setting (capped so a window never gets huge). */
export function stageSize(box: ModelBox, scale: number): Size {
  const w = 2 * box.halfWidth * scale
  const h = (box.above + box.below) * scale
  const cap = Math.min(1, MAX_STAGE_SIDE / Math.max(w, h))
  // Round up so nothing is clipped, but ignore floating-point dust (1.1 × 180 = 198.00000000000003).
  const up = (v: number): number => Math.max(1, Math.ceil(v - 1e-6))
  return { width: up(w * cap), height: up(h * cap) }
}

/** Effective scale after the stage cap. */
export function effectiveScale(box: ModelBox, scale: number): number {
  const w = 2 * box.halfWidth * scale
  const h = (box.above + box.below) * scale
  return scale * Math.min(1, MAX_STAGE_SIDE / Math.max(w, h))
}

/** Where to draw an asset inside the stage so its feet sit on the shared ground point. */
export function assetRect(a: AssetGeometry, box: ModelBox, scale: number, origin: { x: number; y: number }): Rect {
  const s = effectiveScale(box, scale)
  const k = pixelScale(a) * s
  return {
    x: origin.x + box.halfWidth * s - a.anchorX * k,
    y: origin.y + box.above * s - a.groundY * k,
    width: a.width * k,
    height: a.height * k,
  }
}

/**
 * If a pet has no artwork for a behaviour, try related behaviours of the same pet before its
 * idle pose. Another animal's artwork is never used.
 */
export const BEHAVIOR_FALLBACKS: Readonly<Record<string, readonly string[]>> = {
  idle: [],
  walk: ['idle'],
  run: ['walk', 'idle'],
  sit: ['idle'],
  lie: ['sleep', 'sit', 'idle'],
  sleep: ['lie', 'sit', 'idle'],
  wake: ['stretch', 'sit', 'idle'],
  stretch: ['idle'],
  look: ['idle'],
  groom: ['sit', 'idle'],
  scratch: ['groom', 'sit', 'idle'],
  eat: ['sit', 'idle'],
  drink: ['eat', 'sit', 'idle'],
  play: ['jump', 'walk', 'idle'],
  wag: ['idle'],
  roll: ['lie', 'idle'],
  jump: ['play', 'idle'],
  petted: ['wag', 'sit', 'idle'],
  held: ['idle'],
}

export interface BehaviorMap {
  behaviors: Partial<Record<string, string>>
  defaultAsset: string
}

/** Asset key for a behaviour, and whether it is the behaviour's own artwork or a stand-in. */
export function resolveBehaviorAsset(model: BehaviorMap, behavior: string): { key: string; exact: boolean } {
  const own = model.behaviors[behavior]
  if (own) return { key: own, exact: true }
  for (const alt of BEHAVIOR_FALLBACKS[behavior] ?? ['idle']) {
    const k = model.behaviors[alt]
    if (k) return { key: k, exact: false }
  }
  return { key: model.defaultAsset, exact: false }
}
