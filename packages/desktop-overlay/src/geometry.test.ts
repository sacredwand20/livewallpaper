import { describe, expect, it } from 'vitest'
import {
  BASE_PET_HEIGHT,
  anchorOfRect,
  clampRectToArea,
  clampScale,
  displayKeyOf,
  displayNearestPoint,
  dragPosition,
  normalizedFromAnchor,
  petSize,
  placePetWindow,
  rectFromAnchor,
  resizeKeepingAnchor,
  resolveDisplay,
  stepScale,
  windowSizeForPet,
  type DisplayLike,
} from './geometry'

// A 1920x1080 primary monitor with a 48px taskbar, and a second monitor to its right.
const primary: DisplayLike = {
  key: displayKeyOf(1, { x: 0, y: 0, width: 1920, height: 1080 }),
  primary: true,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
}
const secondary: DisplayLike = {
  key: displayKeyOf(2, { x: 1920, y: 0, width: 2560, height: 1440 }),
  primary: false,
  bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
  workArea: { x: 1920, y: 0, width: 2560, height: 1400 },
}

describe('petSize', () => {
  it('scales height from the base and keeps the image aspect', () => {
    expect(petSize({ width: 400, height: 300 }, 1)).toEqual({ width: 240, height: BASE_PET_HEIGHT })
    expect(petSize({ width: 400, height: 300 }, 2)).toEqual({ width: 480, height: 360 })
  })
  it('limits extreme aspect ratios and scales', () => {
    expect(petSize({ width: 5000, height: 100 }, 1).width).toBe(BASE_PET_HEIGHT * 3)
    expect(petSize({ width: 100, height: 100 }, 99).height).toBe(BASE_PET_HEIGHT * 3)
    expect(petSize({ width: 0, height: 0 }, 1)).toEqual({ width: 180, height: 180 })
  })
})

describe('clampScale / stepScale', () => {
  it('clamps to the allowed range and handles bad input', () => {
    expect(clampScale(0.01)).toBe(0.25)
    expect(clampScale(10)).toBe(3)
    expect(clampScale(Number.NaN)).toBe(1)
  })
  it('steps about 10% and rounds to 5%', () => {
    expect(stepScale(1, 1)).toBe(1.1)
    expect(stepScale(1, -1)).toBe(0.9)
    expect(stepScale(3, 1)).toBe(3)
    expect(stepScale(0.25, -1)).toBe(0.25)
  })
})

describe('placement', () => {
  it('puts the feet on the taskbar edge by default', () => {
    const size = windowSizeForPet({ width: 240, height: 180 })
    const rect = placePetWindow(primary, 0.82, 1, size)
    expect(rect.y + rect.height).toBe(1032)
    expect(anchorOfRect(rect).x).toBeCloseTo(1920 * 0.82, 0)
  })
  it('never lets the window leave the work area', () => {
    const size = { width: 300, height: 200 }
    expect(placePetWindow(primary, 1, 1, size)).toEqual({ x: 1620, y: 832, width: 300, height: 200 })
    expect(placePetWindow(primary, 0, 0, size)).toEqual({ x: 0, y: 0, width: 300, height: 200 })
  })
  it('round-trips anchor and normalised position', () => {
    const anchor = { x: 960, y: 516 }
    const n = normalizedFromAnchor(primary.workArea, anchor)
    expect(n).toEqual({ xNorm: 0.5, yNorm: 0.5 })
    expect(anchorOfRect(rectFromAnchor(anchor, { width: 100, height: 50 }))).toEqual(anchor)
  })
  it('clamps oversized rectangles to the top-left of the area', () => {
    expect(clampRectToArea({ x: 500, y: 500, width: 3000, height: 2000 }, primary.workArea)).toEqual({
      x: 0,
      y: 0,
      width: 3000,
      height: 2000,
    })
  })
})

describe('resize and drag', () => {
  it('keeps the feet in place when resizing', () => {
    const current = { x: 1000, y: 800, width: 200, height: 200 }
    const next = resizeKeepingAnchor(current, { width: 100, height: 100 }, primary.workArea)
    expect(anchorOfRect(next)).toEqual(anchorOfRect(current))
  })
  it('moves with the cursor minus the grab offset, inside the work area', () => {
    const size = { width: 200, height: 200 }
    expect(dragPosition({ x: 500, y: 500 }, { x: 50, y: 150 }, size, primary.workArea)).toEqual({
      x: 450,
      y: 350,
      width: 200,
      height: 200,
    })
    // Dragging onto the taskbar stops at the work-area edge.
    expect(dragPosition({ x: 500, y: 1075 }, { x: 50, y: 150 }, size, primary.workArea).y).toBe(832)
  })
})

describe('displays', () => {
  const displays = [primary, secondary]
  it('resolves saved keys with fallbacks', () => {
    expect(resolveDisplay(displays, secondary.key)).toBe(secondary)
    // Windows renumbered the monitor, but its geometry is unchanged.
    expect(resolveDisplay(displays, '99@1920,0,2560x1440')).toBe(secondary)
    // Geometry changed but the id survived.
    expect(resolveDisplay(displays, '2@1920,0,1920x1080')).toBe(secondary)
    // Monitor unplugged: fall back to the primary.
    expect(resolveDisplay(displays, '7@5000,0,800x600')).toBe(primary)
    expect(resolveDisplay(displays, null)).toBe(primary)
    expect(() => resolveDisplay([], null)).toThrow()
  })
  it('finds the display under or nearest a point', () => {
    expect(displayNearestPoint(displays, { x: 2000, y: 10 })).toBe(secondary)
    expect(displayNearestPoint(displays, { x: -300, y: 500 })).toBe(primary)
  })
})
