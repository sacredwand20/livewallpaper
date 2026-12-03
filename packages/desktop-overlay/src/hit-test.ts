import type { Point, Rect, Size } from '@mypet/shared-types'

/** Pixels with alpha at or above this value count as "the pet" for clicks. */
export const ALPHA_THRESHOLD = 24
/** Masks are stored at most this many cells on the longest side. */
export const MASK_MAX_SIDE = 512

export interface AlphaMask {
  width: number
  height: number
  /** 1 where the pet is, 0 where the image is transparent. Row-major. */
  cells: Uint8Array
}

/**
 * Build a click mask from RGBA pixels. Large images are reduced to at most MASK_MAX_SIDE cells per
 * side; a cell counts as opaque if any pixel in it does, so thin parts (ears, tails, whiskers)
 * stay clickable.
 */
export function createAlphaMask(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  threshold = ALPHA_THRESHOLD,
  maxSide = MASK_MAX_SIDE,
): AlphaMask {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return { width: 0, height: 0, cells: new Uint8Array(0) }
  }
  const factor = Math.max(1, Math.ceil(Math.max(width, height) / maxSide))
  const mw = Math.ceil(width / factor)
  const mh = Math.ceil(height / factor)
  const cells = new Uint8Array(mw * mh)
  for (let y = 0; y < height; y++) {
    const row = ((y / factor) | 0) * mw
    for (let x = 0; x < width; x++) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 0) >= threshold) cells[row + ((x / factor) | 0)] = 1
    }
  }
  return { width: mw, height: mh, cells }
}

/** Test a point given in normalised image coordinates (0..1 on both axes). */
export function maskHit(mask: AlphaMask, u: number, v: number): boolean {
  if (mask.width === 0 || !(u >= 0 && u < 1 && v >= 0 && v < 1)) return false
  const x = Math.floor(u * mask.width)
  const y = Math.floor(v * mask.height)
  return mask.cells[y * mask.width + x] === 1
}

/** Share of the mask that is opaque, 0..1. Used to detect images with no visible pet. */
export function opaqueFraction(mask: AlphaMask): number {
  if (mask.cells.length === 0) return 0
  let n = 0
  for (const c of mask.cells) n += c
  return n / mask.cells.length
}

/**
 * Where the pet image is drawn inside its window: as large as fits above the bottom edge
 * (inside the side and top margins), centred horizontally, feet on the bottom edge.
 */
export function imageRectInWindow(image: Size, windowSize: Size, margin: number): Rect {
  const availW = Math.max(1, windowSize.width - margin * 2)
  const availH = Math.max(1, windowSize.height - margin)
  if (image.width <= 0 || image.height <= 0) return { x: margin, y: margin, width: availW, height: availH }
  const s = Math.min(availW / image.width, availH / image.height)
  const width = image.width * s
  const height = image.height * s
  return { x: margin + (availW - width) / 2, y: margin + (availH - height), width, height }
}

/** Whether a point in window coordinates lands on a visible part of the pet. */
export function pointHitsPet(mask: AlphaMask, imageRect: Rect, p: Point): boolean {
  if (imageRect.width <= 0 || imageRect.height <= 0) return false
  return maskHit(mask, (p.x - imageRect.x) / imageRect.width, (p.y - imageRect.y) / imageRect.height)
}
