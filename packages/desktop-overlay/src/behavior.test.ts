import { describe, expect, it } from 'vitest'
import type { Behavior } from '@mypet/shared-types'
import {
  CHOOSABLE,
  StrokeDetector,
  behaviorWeights,
  canDo,
  durationFor,
  minutesOf,
  moveSpeed,
  pickWeighted,
  routineAt,
  dayPartAt,
  type RoutineState,
  stepToward,
  walkRange,
  walkTarget,
  type ChoiceInput,
} from './behavior'

/** Deterministic pseudo-random numbers for repeatable tests. */
function seeded(seed = 1): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const base = (over: Partial<ChoiceInput> = {}): ChoiceInput => ({
  personality: 'calm',
  activityLevel: 3,
  abilities: new Set<Behavior>(['idle']),
  movement: 'stays',
  routine: { bedtime: false, mealtime: false },
  previous: null,
  ...over,
})

describe('behaviour choice', () => {
  it('only offers what the pet has its own artwork for', () => {
    const w = behaviorWeights(base({ abilities: new Set<Behavior>(['idle', 'sit', 'sleep']) }))
    expect(Object.keys(w).sort()).toEqual(['idle', 'sit', 'sleep'])
    // A photo-only pet that may not glide never walks.
    expect(behaviorWeights(base({ abilities: new Set<Behavior>(['idle', 'walk']), movement: 'stays' })).walk).toBeUndefined()
    // Gliding allows "walk" but never running.
    const glide = behaviorWeights(base({ abilities: new Set<Behavior>(['idle', 'run']), movement: 'glides' }))
    expect(glide.walk).toBeGreaterThan(0)
    expect(glide.run).toBeUndefined()
    expect(canDo('run', new Set<Behavior>(['run']), 'walks')).toBe(true)
  })

  it('never picks something it cannot do, over many draws', () => {
    const rng = seeded(7)
    const input = base({ abilities: new Set<Behavior>(['idle', 'sit', 'groom']), movement: 'walks', personality: 'playful', activityLevel: 5 })
    const seen = new Set<string>()
    for (let i = 0; i < 2000; i++) seen.add(pickWeighted(behaviorWeights(input), rng))
    expect([...seen].sort()).toEqual(['groom', 'idle', 'sit', 'walk'])
  })

  it('personality and activity level shift the odds', () => {
    const all = new Set<Behavior>(CHOOSABLE)
    const share = (input: ChoiceInput, b: string): number => {
      const w = behaviorWeights(input) as Record<string, number>
      return (w[b] ?? 0) / Object.values(w).reduce((a, x) => a + x, 0)
    }
    const playful = base({ personality: 'playful', abilities: all, movement: 'walks', activityLevel: 5 })
    const sleepy = base({ personality: 'sleepy', abilities: all, movement: 'walks', activityLevel: 1 })
    expect(share(playful, 'play')).toBeGreaterThan(share(sleepy, 'play') * 4)
    expect(share(sleepy, 'sleep')).toBeGreaterThan(share(playful, 'sleep') * 4)
    expect(share(base({ personality: 'curious', abilities: all }), 'look')).toBeGreaterThan(share(base({ abilities: all }), 'look'))
  })

  it('bedtime favours sleeping and mealtimes favour eating', () => {
    const all = new Set<Behavior>(CHOOSABLE)
    const day = behaviorWeights(base({ abilities: all, movement: 'walks' }))
    const night = behaviorWeights(base({ abilities: all, movement: 'walks', routine: { bedtime: true, mealtime: false } }))
    const meal = behaviorWeights(base({ abilities: all, movement: 'walks', routine: { bedtime: false, mealtime: true } }))
    expect((night.sleep ?? 0) / (day.sleep ?? 1)).toBeCloseTo(8)
    expect(night.walk ?? 0).toBeLessThan((day.walk ?? 0) / 5)
    expect((meal.eat ?? 0) / (day.eat ?? 1)).toBeCloseTo(10)
  })

  it('is less likely to repeat what it just did', () => {
    const input = base({ abilities: new Set<Behavior>(['idle', 'sit']) })
    expect(behaviorWeights({ ...input, previous: 'sit' }).sit).toBeLessThan(behaviorWeights(input).sit as number)
    expect(pickWeighted({}, seeded())).toBe('idle')
  })
})

describe('routine', () => {
  it('reads times and handles bedtimes past midnight', () => {
    expect(minutesOf('07:30')).toBe(450)
    expect(minutesOf('24:00')).toBeNull()
    const bed = { from: '23:00', to: '07:00' }
    expect(routineAt(minutesOf('23:30') as number, bed, []).bedtime).toBe(true)
    expect(routineAt(minutesOf('03:00') as number, bed, []).bedtime).toBe(true)
    expect(routineAt(minutesOf('07:00') as number, bed, []).bedtime).toBe(false)
    expect(routineAt(minutesOf('14:00') as number, { from: '13:00', to: '15:00' }, []).bedtime).toBe(true)
    expect(routineAt(600, null, []).bedtime).toBe(false)
    expect(routineAt(600, { from: '10:00', to: '10:00' }, []).bedtime).toBe(false)
  })

  it('counts half an hour either side of a mealtime, across midnight too', () => {
    expect(routineAt(minutesOf('08:20') as number, null, ['08:00']).mealtime).toBe(true)
    expect(routineAt(minutesOf('08:31') as number, null, ['08:00']).mealtime).toBe(false)
    expect(routineAt(minutesOf('23:50') as number, null, ['00:10']).mealtime).toBe(true)
  })
})

describe('durations', () => {
  const opts = { activityLevel: 3, routine: { bedtime: false, mealtime: false } }
  it('plays one-shot animations once, and finishes the current pass of looping ones', () => {
    const jump = { kind: 'animation' as const, frames: 12, fps: 12, speed: 1 }
    expect(durationFor('jump', jump, opts, seeded())).toBe(1200)
    const sit = { kind: 'animation' as const, frames: 30, fps: 10, speed: 1 }
    const ms = durationFor('sit', sit, opts, seeded(3))
    expect(ms % 3000).toBe(0)
    expect(ms).toBeGreaterThanOrEqual(9000)
  })

  it('sleeps much longer at bedtime, and lazy pets sit longer', () => {
    const rng = seeded(5)
    const day = durationFor('sleep', null, opts, rng)
    expect(day).toBeLessThanOrEqual(240_000)
    expect(durationFor('sleep', null, { ...opts, routine: { bedtime: true, mealtime: false } }, rng)).toBeGreaterThanOrEqual(300_000)
    const lazy = durationFor('idle', null, { ...opts, activityLevel: 1 }, seeded(9))
    const busy = durationFor('idle', null, { ...opts, activityLevel: 5 }, seeded(9))
    expect(lazy).toBeGreaterThan(busy)
  })
})

describe('walking', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 }

  it('stays on the display and near the resting spot', () => {
    expect(walkRange(area, 200, 'taskbar')).toEqual({ min: 0, max: 1720 })
    const left = walkRange(area, 200, 'left')
    expect(left.min).toBe(0)
    expect(left.max).toBeCloseTo(602)
    const right = walkRange({ x: 1920, y: 0, width: 1280, height: 984 }, 200, 'right')
    expect(right.max).toBe(3000)
    expect(right.min).toBe(3000 - 400)
  })

  it('picks targets inside the range, far enough to be worth it, away from other pets', () => {
    const rng = seeded(11)
    const range = walkRange(area, 200, 'taskbar')
    for (let i = 0; i < 200; i++) {
      const x = rng() * 1720
      const t = walkTarget(x, 200, range, rng, { avoid: [800] })
      expect(t).not.toBeNull()
      expect(t as number).toBeGreaterThanOrEqual(0)
      expect(t as number).toBeLessThanOrEqual(1720)
      expect(Math.abs((t as number) - x)).toBeGreaterThanOrEqual(150)
    }
    expect(walkTarget(0, 200, { min: 0, max: 50 }, rng)).toBeNull()
  })

  it('walks to the side of the mouse, not underneath it', () => {
    const range = walkRange(area, 200, 'taskbar')
    expect(walkTarget(100, 200, range, seeded(), { toward: 1500 })).toBeCloseTo(1290)
    expect(walkTarget(1500, 200, range, seeded(), { toward: 300 })).toBeCloseTo(310)
    // Already beside the mouse: nowhere to go.
    expect(walkTarget(1290, 200, range, seeded(), { toward: 1500 })).toBeNull()
  })

  it('steps at a steady speed and arrives exactly', () => {
    let s = { x: 0, done: false }
    let n = 0
    while (!s.done && n < 100) {
      s = stepToward(s.x, 100, 300, 33)
      n++
    }
    expect(s.x).toBe(100)
    expect(n).toBe(11)
    expect(stepToward(100, 50, 300, 33).x).toBeCloseTo(90.1)
    expect(moveSpeed(180, 'walk')).toBeCloseTo(81)
    expect(moveSpeed(180, 'run')).toBeGreaterThan(moveSpeed(180, 'walk'))
    expect(moveSpeed(180, 'walk', 2)).toBeCloseTo(162)
    expect(moveSpeed(10, 'glide')).toBe(20)
  })
})

describe('petting', () => {
  it('recognises the mouse stroking back and forth, once per gesture', () => {
    const d = new StrokeDetector()
    const xs = [0, 20, 40, 20, 0, 20, 40, 20, 0]
    const hits = xs.map((x, i) => d.feed(x, i * 100))
    expect(hits.filter(Boolean)).toHaveLength(1)
    // Within the cool-down, more stroking doesn't count again.
    expect([40, 0, 40, 0].map((x, i) => d.feed(x, 1000 + i * 100)).some(Boolean)).toBe(false)
  })

  it('ignores the mouse just passing over or jittering', () => {
    const d = new StrokeDetector()
    expect([0, 30, 60, 90, 120, 150].map((x, i) => d.feed(x, i * 50)).some(Boolean)).toBe(false)
    d.reset()
    expect([0, 2, 0, 2, 0, 2, 0, 2].map((x, i) => d.feed(x, i * 50)).some(Boolean)).toBe(false)
    d.reset()
    // Slow strokes spread over many seconds don't count.
    expect([0, 40, 0, 40, 0].map((x, i) => d.feed(x, i * 2000)).some(Boolean)).toBe(false)
  })
})

describe('daily routine and quiet hours', () => {
  const all = new Set<Behavior>(['sit', 'lie', 'sleep', 'stretch', 'look', 'groom', 'eat', 'drink', 'play', 'wag', 'roll', 'jump', 'run', 'walk'])
  const weights = (routine: RoutineState, favorites: Behavior[] = []) =>
    behaviorWeights({ personality: 'calm', activityLevel: 3, abilities: all, movement: 'walks', routine, previous: null, favorites })

  it('knows the part of the day and quiet hours that run past midnight', () => {
    expect([300, 659, 660, 1019, 1020, 1319, 1320, 299].map(dayPartAt)).toEqual(['morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night'])
    const quiet = { from: '22:00', to: '07:00' }
    expect(routineAt(minutesOf('23:00') as number, null, [], { quietHours: quiet }).quiet).toBe(true)
    expect(routineAt(minutesOf('12:00') as number, null, [], { quietHours: quiet }).quiet).toBe(false)
    expect(routineAt(minutesOf('12:00') as number, null, []).part).toBe('day')
  })

  it('routines off: no bedtime, mealtimes or parts of the day (quiet hours still apply)', () => {
    const r = routineAt(minutesOf('23:30') as number, { from: '22:00', to: '07:00' }, ['23:30'], { routines: false, quietHours: { from: '23:00', to: '23:59' } })
    expect(r).toEqual({ bedtime: false, mealtime: false, part: null, quiet: true })
  })

  it('mornings bring stretching, evenings rest, quiet hours calm, favourites more often', () => {
    const base = { bedtime: false, mealtime: false }
    expect(weights({ ...base, part: 'morning' }).stretch).toBeGreaterThan((weights({ ...base, part: 'day' }).stretch ?? 0) * 2)
    expect(weights({ ...base, part: 'evening' }).lie).toBeGreaterThan(weights({ ...base, part: 'day' }).lie ?? 0)
    const quiet = weights({ ...base, part: 'day', quiet: true })
    expect(quiet.run).toBeUndefined()
    expect(quiet.walk).toBeLessThan((weights({ ...base, part: 'day' }).walk ?? 0) * 0.3)
    expect(weights({ ...base }, ['groom']).groom).toBeCloseTo((weights({ ...base }).groom ?? 0) * 2.5)
  })
})

