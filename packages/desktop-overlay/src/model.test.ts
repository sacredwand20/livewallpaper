import { describe, expect, it } from 'vitest'
import { assetRect, modelBox, stageSize, MAX_STAGE_SIDE } from './model'

const standing = { width: 200, height: 300, anchorX: 100, groundY: 300, displayHeight: 180 }
const lying = { width: 400, height: 150, anchorX: 150, groundY: 146, displayHeight: 90 }

describe('model box', () => {
  it('fits every asset around a shared foot point', () => {
    const box = modelBox([standing, lying])
    expect(box.above).toBeCloseTo(180)
    // lying: k=0.6, right side (400-150)*0.6 = 150 is the widest half
    expect(box.halfWidth).toBeCloseTo(150)
    expect(box.below).toBeCloseTo(2.4)
    expect(stageSize(box, 1)).toEqual({ width: 300, height: 183 })
  })

  it('places each asset with its feet on the ground line, centred', () => {
    const box = modelBox([standing, lying])
    const r1 = assetRect(standing, box, 1, { x: 10, y: 5 })
    expect(r1.x + r1.width / 2).toBeCloseTo(10 + 150)
    expect(r1.y + r1.height).toBeCloseTo(5 + 180)
    const r2 = assetRect(lying, box, 2, { x: 0, y: 0 })
    expect(r2.x + 150 * 0.6 * 2).toBeCloseTo(300) // anchor at the centre of a 600-wide stage
    expect(r2.y + 146 * 0.6 * 2).toBeCloseTo(360)
  })

  it('rounds up without floating-point surprises', () => {
    const box = modelBox([standing])
    expect(stageSize(box, 1.1).height).toBe(198)
    expect(stageSize(box, 1.105).height).toBe(199)
  })

  it('caps the stage size', () => {
    const big = { ...standing, displayHeight: 5000 }
    const s = stageSize(modelBox([big]), 3)
    expect(Math.max(s.width, s.height)).toBeLessThanOrEqual(MAX_STAGE_SIDE)
  })
})

import { resolveBehaviorAsset } from './model'

describe('behaviour fallbacks', () => {
  const model = { behaviors: { idle: 'pose:a', lie: 'pose:b', walk: 'anim:w' }, defaultAsset: 'pose:a' }
  it('uses the pet\'s own artwork, then related behaviours, then idle', () => {
    expect(resolveBehaviorAsset(model, 'walk')).toEqual({ key: 'anim:w', exact: true })
    expect(resolveBehaviorAsset(model, 'sleep')).toEqual({ key: 'pose:b', exact: false })
    expect(resolveBehaviorAsset(model, 'run')).toEqual({ key: 'anim:w', exact: false })
    expect(resolveBehaviorAsset(model, 'eat')).toEqual({ key: 'pose:a', exact: false })
    expect(resolveBehaviorAsset({ behaviors: {}, defaultAsset: 'x' }, 'jump')).toEqual({ key: 'x', exact: false })
  })
})
