import { describe, expect, it } from 'vitest'
import { PLAY_KINDS, PLAY_SIZES, playBounds, playExpired, startPlay, stepPlay, touchPlay, touchesPlay } from './playground'

const area = { x: 1920, y: 0, width: 1280, height: 1000 }
const seq = (...v: number[]) => {
  let i = 0
  return () => v[i++ % v.length]!
}

describe('playground', () => {
  it('starts beside the pet, on its floor, inside the display', () => {
    for (const kind of PLAY_KINDS) {
      const s = startPlay(kind, 'd2', area, 980, 1950, 0, seq(0.2, 0.5))
      const b = playBounds(s)
      expect(b.x).toBeGreaterThanOrEqual(area.x)
      expect(b.x + b.width).toBeLessThanOrEqual(area.x + area.width)
      expect(b.y + b.height).toBeLessThanOrEqual(980 + 1)
      expect(Math.abs(s.x - 1950)).toBeGreaterThanOrEqual(80)
    }
  })

  it('never leaves the display however long it plays, and the floor is respected', () => {
    for (const kind of PLAY_KINDS) {
      let s = startPlay(kind, 'd2', area, 990, 3150, 0, Math.random)
      for (let t = 0; t < 120_000; t += 33) {
        s = stepPlay(s, 33, t, Math.random)
        if (t % 3000 === 0) s = touchPlay(s, s.x - 10, t, Math.random)
        const b = playBounds(s)
        expect(b.x).toBeGreaterThanOrEqual(area.x - 1)
        expect(b.x + b.width).toBeLessThanOrEqual(area.x + area.width + 1)
        expect(b.y).toBeGreaterThanOrEqual(area.y - 1)
        expect(b.y + b.height).toBeLessThanOrEqual(990 + 1)
      }
    }
  })

  it('a batted ball rolls away from the pet and comes to rest; a toy mouse runs away', () => {
    let ball = startPlay('ball', 'd', area, 990, 2500, 0, seq(0.9))
    const petX = ball.x - 30
    ball = touchPlay(ball, petX, 1000, seq(0.5))
    expect(ball.vx).toBeGreaterThan(0)
    const from = ball.x
    for (let t = 1000; t < 20_000; t += 33) ball = stepPlay(ball, 33, t, Math.random)
    expect(ball.x).toBeGreaterThan(from + 100)
    expect(ball.vx).toBe(0)

    const mouse = touchPlay(startPlay('mouse', 'd', area, 990, 2500, 0, seq(0.9)), 2000, 0, seq(0.5))
    expect(Math.sign(mouse.target - mouse.x)).toBe(Math.sign(mouse.x - 2000) || 1)
  })

  it('knows when a pet touches it and when it has been out long enough', () => {
    const s = startPlay('laser', 'd', area, 990, 2500, 0, seq(0.9))
    const size = PLAY_SIZES.laser
    expect(touchesPlay(s, { x: s.x - 100, y: 0, width: 100, height: 100 })).toBe(true)
    expect(touchesPlay(s, { x: s.x + size + 20, y: 0, width: 100, height: 100 })).toBe(false)
    expect(playExpired(s, 60_000)).toBe(false)
    expect(playExpired(s, 3 * 60_000)).toBe(true)
  })
})
