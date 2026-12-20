import { describe, expect, it } from 'vitest'
import { createAlphaMask, imageRectInWindow, maskHit, opaqueFraction, pointHitsPet } from './hit-test'
import { readPngSize } from './png'

/** RGBA image where the given predicate decides which pixels are opaque. */
function image(width: number, height: number, opaque: (x: number, y: number) => boolean): Uint8Array {
  const px = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) px[(y * width + x) * 4 + 3] = opaque(x, y) ? 255 : 0
  return px
}

describe('alpha mask', () => {
  it('marks opaque pixels only', () => {
    const mask = createAlphaMask(image(4, 2, (x) => x < 2), 4, 2)
    expect(mask.width).toBe(4)
    expect(Array.from(mask.cells)).toEqual([1, 1, 0, 0, 1, 1, 0, 0])
    expect(opaqueFraction(mask)).toBe(0.5)
  })

  it('ignores nearly transparent edge pixels', () => {
    const px = new Uint8Array(4)
    px[3] = 10
    expect(createAlphaMask(px, 1, 1).cells[0]).toBe(0)
    px[3] = 24
    expect(createAlphaMask(px, 1, 1).cells[0]).toBe(1)
  })

  it('downsamples large images but keeps one-pixel details clickable', () => {
    const mask = createAlphaMask(image(2000, 1000, (x, y) => x === 1500 && y === 10), 2000, 1000)
    expect(Math.max(mask.width, mask.height)).toBeLessThanOrEqual(512)
    expect(maskHit(mask, 1500 / 2000, 10 / 1000)).toBe(true)
    expect(maskHit(mask, 0.1, 0.9)).toBe(false)
  })

  it('handles empty or short input safely', () => {
    const mask = createAlphaMask(new Uint8Array(3), 2, 2)
    expect(mask.width).toBe(0)
    expect(maskHit(mask, 0.5, 0.5)).toBe(false)
    expect(opaqueFraction(mask)).toBe(0)
  })

  it('rejects coordinates outside the image', () => {
    const mask = createAlphaMask(image(2, 2, () => true), 2, 2)
    for (const [u, v] of [[-0.01, 0.5], [1, 0.5], [0.5, 1], [Number.NaN, 0.5]] as const) expect(maskHit(mask, u, v)).toBe(false)
  })
})

describe('image placement inside the pet window', () => {
  it('puts the feet on the bottom edge, centred, inside the margins', () => {
    const r = imageRectInWindow({ width: 400, height: 300 }, { width: 264, height: 192 }, 12)
    expect(r).toEqual({ x: 12, y: 12, width: 240, height: 180 })
  })

  it('letterboxes when the window aspect differs', () => {
    const r = imageRectInWindow({ width: 100, height: 100 }, { width: 224, height: 112 }, 12)
    expect(r.height).toBe(100)
    expect(r.width).toBe(100)
    expect(r.x).toBe(62)
    expect(r.y + r.height).toBe(112)
  })

  it('maps window points to the mask', () => {
    const mask = createAlphaMask(image(2, 1, (x) => x === 0), 2, 1)
    const rect = { x: 10, y: 10, width: 100, height: 50 }
    expect(pointHitsPet(mask, rect, { x: 20, y: 30 })).toBe(true)
    expect(pointHitsPet(mask, rect, { x: 90, y: 30 })).toBe(false)
    expect(pointHitsPet(mask, rect, { x: 5, y: 30 })).toBe(false)
  })
})

describe('readPngSize', () => {
  const header = (w: number, h: number): Uint8Array => {
    const b = new Uint8Array(33)
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(b.buffer).setUint32(16, w)
    new DataView(b.buffer).setUint32(20, h)
    return b
  }
  it('reads dimensions', () => expect(readPngSize(header(451, 300))).toEqual({ width: 451, height: 300 }))
  it('rejects non-PNG data, zero and oversized dimensions', () => {
    expect(readPngSize(new TextEncoder().encode('GIF89a this is not a png file'))).toBeNull()
    expect(readPngSize(header(0, 10))).toBeNull()
    expect(readPngSize(header(9000, 10))).toBeNull()
    expect(readPngSize(header(10, 10).subarray(0, 20))).toBeNull()
  })
})
