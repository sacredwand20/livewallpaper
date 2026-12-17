import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { modelBox } from '@mypet/desktop-overlay'
import { DEFAULT_PET_BEHAVIOR, type Behavior, type PetBehaviorSettings, type VisualAsset, type VisualModel } from '@mypet/shared-types'
import { BehaviorEngine, type EngineHost, type EnginePet, type PetFrame } from './behavior-engine'

function seeded(seed = 1): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function asset(key: string, kind: 'pose' | 'animation'): VisualAsset {
  return {
    key,
    kind,
    urls: kind === 'animation' ? Array.from({ length: 8 }, (_, i) => `u${i}`) : ['u'],
    fps: kind === 'animation' ? 8 : 0,
    width: 100,
    height: 100,
    anchorX: 50,
    groundY: 100,
    displayHeight: 180,
    facing: 'right',
    loopMode: 'loop',
    speed: 1,
  }
}

/** A pet model: each behaviour gets its own pose ('p') or animation ('a'). */
function model(spec: Partial<Record<Behavior, 'p' | 'a'>>): VisualModel {
  const assets: VisualAsset[] = []
  const behaviors: Partial<Record<Behavior, string>> = {}
  for (const [b, k] of Object.entries(spec)) {
    const a = asset(`${k}:${b}`, k === 'a' ? 'animation' : 'pose')
    assets.push(a)
    behaviors[b as Behavior] = a.key
  }
  return { assets, box: modelBox(assets), behaviors, defaultAsset: behaviors.idle as string, photoMotion: 'breathing', allowMirror: true }
}

function pet(id: string, spec: Partial<Record<Behavior, 'p' | 'a'>>, settings: Partial<PetBehaviorSettings> = {}, personality: EnginePet['profile']['personality'] = 'playful'): EnginePet {
  return {
    id,
    profile: { personality, activityLevel: 5, restingSpot: 'taskbar' },
    settings: { ...DEFAULT_PET_BEHAVIOR, bedtime: null, mealtimes: [], ...settings },
    model: model(spec),
  }
}

class FakeHost implements EngineHost {
  plays: { petId: string; behavior: Behavior; facing?: string; once?: boolean }[] = []
  effects: string[] = []
  moving = new Map<string, boolean>()
  saved: string[] = []
  frames = new Map<string, PetFrame>()
  dragging = new Set<string>()
  cursorAt = { x: 1800, y: 500 }
  xs = new Map<string, number[]>()

  put(id: string, x: number, display = 'd1', area = { x: 0, y: 0, width: 1920, height: 1040 }): void {
    this.frames.set(id, { bounds: { x, y: 840, width: 200, height: 200 }, area, displayKey: display })
  }
  play(petId: string, p: { behavior: Behavior; facing?: 'left' | 'right'; once?: boolean }): boolean {
    if (!this.frames.has(petId)) return false
    this.plays.push({ petId, ...p })
    return true
  }
  effect(petId: string, effect: 'hearts'): void {
    this.effects.push(`${petId}:${effect}`)
  }
  setMoving(petId: string, moving: boolean): void {
    this.moving.set(petId, moving)
  }
  frame(petId: string): PetFrame | null {
    return this.dragging.has(petId) ? null : (this.frames.get(petId) ?? null)
  }
  moveX(petId: string, x: number): void {
    const f = this.frames.get(petId)
    if (!f) return
    f.bounds = { ...f.bounds, x }
    this.xs.set(petId, [...(this.xs.get(petId) ?? []), x])
  }
  saveSpot(petId: string): void {
    this.saved.push(petId)
  }
  cursor(): { x: number; y: number } {
    return this.cursorAt
  }
  toy: { displayKey: string; x: number; fast: boolean } | null = null
  touches: string[] = []
  plaything(): { displayKey: string; x: number; fast: boolean } | null {
    return this.toy
  }
  touched(petId: string): void {
    this.touches.push(petId)
  }
  last(petId: string): Behavior | undefined {
    return this.plays.filter((p) => p.petId === petId).at(-1)?.behavior
  }
  played(petId: string): Set<Behavior> {
    return new Set(this.plays.filter((p) => p.petId === petId).map((p) => p.behavior))
  }
}

const MIN = 60_000
let host: FakeHost
let engine: BehaviorEngine

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 16, 14, 0))
  host = new FakeHost()
})
afterEach(() => {
  engine?.dispose()
  vi.useRealTimers()
})

const make = (seed = 3): BehaviorEngine => new BehaviorEngine(host, { rng: seeded(seed), clock: () => new Date() })

describe('behaviour engine', () => {
  it('a photo-only pet never moves across the screen and only does what it has photos for', () => {
    engine = make()
    host.put('cat', 500)
    engine.sync([pet('cat', { idle: 'p', sit: 'p', walk: 'p' })])
    vi.advanceTimersByTime(30 * MIN)
    expect(host.xs.get('cat')).toBeUndefined()
    expect(host.frames.get('cat')?.bounds.x).toBe(500)
    expect([...host.played('cat')].every((b) => b === 'idle' || b === 'sit')).toBe(true)
    expect(host.played('cat').has('sit')).toBe(true)
  })

  it('with its own walking animation it walks within its display, facing the way it goes, and remembers the spot', () => {
    engine = make(5)
    host.put('dog', 900)
    engine.sync([pet('dog', { idle: 'a', walk: 'a' })])
    vi.advanceTimersByTime(20 * MIN)
    const xs = host.xs.get('dog') ?? []
    expect(xs.length).toBeGreaterThan(10)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs)).toBeLessThanOrEqual(1720)
    expect(host.saved).toContain('dog')
    const walks = host.plays.filter((p) => p.behavior === 'walk')
    expect(walks.length).toBeGreaterThan(0)
    expect(walks.every((w) => w.facing === 'left' || w.facing === 'right')).toBe(true)
  })

  it('does not wander when "walk around" is off, but walks when asked to', () => {
    engine = make(5)
    host.put('dog', 900)
    engine.sync([pet('dog', { idle: 'a', walk: 'a' }, { roam: false })])
    vi.advanceTimersByTime(20 * MIN)
    expect(host.xs.get('dog')).toBeUndefined()
    expect(engine.command('dog', 'walk')).toBe(true)
    vi.advanceTimersByTime(MIN)
    expect((host.xs.get('dog') ?? []).length).toBeGreaterThan(0)
  })

  it('a photo-only pet glides only when allowed; otherwise "walk" plays in place', () => {
    engine = make()
    host.put('cat', 500)
    engine.sync([pet('cat', { idle: 'p' })])
    expect(engine.command('cat', 'walk')).toBe(true)
    vi.advanceTimersByTime(MIN)
    expect(host.xs.get('cat')).toBeUndefined()
    engine.sync([pet('cat', { idle: 'p' }, { glideWhenNoWalk: true })])
    expect(engine.command('cat', 'walk')).toBe(true)
    vi.advanceTimersByTime(MIN)
    expect((host.xs.get('cat') ?? []).length).toBeGreaterThan(0)
  })

  it('stops walking when the mouse is over the pet, and looks at you if it can', () => {
    engine = make()
    host.put('dog', 300)
    engine.sync([pet('dog', { idle: 'a', walk: 'a', look: 'a' })])
    expect(engine.command('dog', 'walk')).toBe(true)
    vi.advanceTimersByTime(500)
    expect(host.moving.get('dog')).toBe(true)
    engine.hover('dog', true)
    expect(host.moving.get('dog')).toBe(false)
    expect(host.last('dog')).toBe('look')
    const x = host.frames.get('dog')?.bounds.x
    vi.advanceTimersByTime(5 * MIN)
    expect(host.frames.get('dog')?.bounds.x).toBe(x)
    expect(engine.snapshot()[0]).toMatchObject({ behavior: 'look', walking: false })
    engine.hover('dog', false)
    vi.advanceTimersByTime(5 * MIN)
    expect(engine.snapshot()[0]?.mode).not.toBe('command')
  })

  it('petting shows hearts and the petted reaction, unless reactions are off', () => {
    engine = make()
    host.put('cat', 500)
    engine.sync([pet('cat', { idle: 'p', petted: 'a' })])
    engine.hover('cat', true)
    engine.petted('cat')
    expect(host.effects).toEqual(['cat:hearts'])
    expect(host.last('cat')).toBe('petted')
    vi.advanceTimersByTime(10_000)
    expect(host.last('cat')).toBe('idle')
    engine.sync([pet('cat', { idle: 'p', petted: 'a' }, { reactToMouse: false })])
    engine.petted('cat')
    engine.poke('cat')
    expect(host.effects).toHaveLength(1)
  })

  it('a double-click gets a jump or play if the pet has one', () => {
    engine = make()
    host.put('cat', 500)
    engine.sync([pet('cat', { idle: 'p', jump: 'a' })])
    engine.poke('cat')
    expect(host.plays.at(-1)).toMatchObject({ behavior: 'jump', once: true })
    // Without the jump artwork it goes back to idle, and a double-click does nothing.
    engine.sync([pet('cat', { idle: 'p' })])
    expect(host.last('cat')).toBe('idle')
    host.plays = []
    engine.poke('cat')
    expect(host.plays).toEqual([])
  })

  it('being picked up plays "held" and nothing moves until it is put down', () => {
    engine = make(5)
    host.put('dog', 900)
    engine.sync([pet('dog', { idle: 'a', walk: 'a', held: 'a' })])
    host.dragging.add('dog')
    engine.held('dog', true)
    vi.advanceTimersByTime(300)
    expect(host.last('dog')).toBe('held')
    vi.advanceTimersByTime(10 * MIN)
    expect(host.last('dog')).toBe('held')
    expect(host.xs.get('dog')).toBeUndefined()
    host.dragging.delete('dog')
    engine.held('dog', false)
    expect(host.last('dog')).toBe('idle')
    vi.advanceTimersByTime(10 * MIN)
    expect(host.played('dog').has('walk')).toBe(true)
    // A quick click is not a pick-up.
    engine.hover('dog', true)
    host.plays = []
    engine.held('dog', true)
    vi.advanceTimersByTime(100)
    engine.held('dog', false)
    expect(host.played('dog').has('held')).toBe(false)
  })

  it('naps while you are away (if it has sleeping artwork) and wakes up when you are back', () => {
    engine = make()
    host.put('cat', 500)
    host.put('dog', 900)
    engine.sync([pet('cat', { idle: 'p', sleep: 'a', wake: 'a' }), pet('dog', { idle: 'p', walk: 'a' })])
    engine.setAway(true)
    expect(host.last('cat')).toBe('sleep')
    expect(host.last('dog')).toBe('idle')
    host.plays = []
    vi.advanceTimersByTime(60 * MIN)
    expect(host.plays).toEqual([])
    expect(host.xs.get('dog')).toBeUndefined()
    engine.setAway(false)
    expect(host.last('cat')).toBe('wake')
    vi.advanceTimersByTime(20 * MIN)
    expect(host.played('dog').has('walk')).toBe(true)
  })

  it('with "do things on their own" off, pets stay idle, but the menu still works', () => {
    engine = make()
    engine.setActivity({ autonomous: false, sleepWhenAway: true, awayMinutes: 5, pauseInFullscreen: true, quietHours: null })
    host.put('cat', 500)
    engine.sync([pet('cat', { idle: 'p', sit: 'p', groom: 'a' })])
    vi.advanceTimersByTime(30 * MIN)
    expect([...host.played('cat')]).toEqual([])
    expect(engine.command('cat', 'groom')).toBe(true)
    expect(host.last('cat')).toBe('groom')
    vi.advanceTimersByTime(30_000)
    expect(host.last('cat')).toBe('idle')
    vi.advanceTimersByTime(30 * MIN)
    expect(host.last('cat')).toBe('idle')
  })

  it('stops while the screen is locked', () => {
    engine = make(5)
    host.put('dog', 900)
    engine.sync([pet('dog', { idle: 'a', walk: 'a', sit: 'a' })])
    engine.setPaused(true)
    host.plays = []
    vi.advanceTimersByTime(60 * MIN)
    expect(host.plays).toEqual([])
    expect(host.xs.get('dog')).toBeUndefined()
    engine.setPaused(false)
    vi.advanceTimersByTime(10 * MIN)
    expect(host.plays.length).toBeGreaterThan(0)
  })

  it('a sleepy pet mostly sleeps at bedtime', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 2, 0))
    engine = make(9)
    host.put('cat', 500)
    engine.sync([pet('cat', { idle: 'p', sit: 'p', sleep: 'p', play: 'a' }, { bedtime: { from: '22:00', to: '07:00' } }, 'sleepy')])
    let sleeping = 0
    let total = 0
    for (let i = 0; i < 240; i++) {
      vi.advanceTimersByTime(MIN)
      total++
      if (host.last('cat') === 'sleep') sleeping++
    }
    expect(sleeping / total).toBeGreaterThan(0.6)
  })

  it('pets on the same display avoid stopping on top of each other, and commands need the pet on screen', () => {
    engine = make(2)
    host.put('a', 100)
    host.put('b', 1600)
    engine.sync([pet('a', { idle: 'a', walk: 'a' }), pet('b', { idle: 'a', walk: 'a' })])
    vi.advanceTimersByTime(30 * MIN)
    expect((host.xs.get('a') ?? []).length).toBeGreaterThan(0)
    expect(engine.command('missing', 'sit')).toBe(false)
    host.dragging.add('a')
    expect(engine.command('a', 'sit')).toBe(false)
  })

  it('now and then a pet walks over to another pet and they say hello, each with its own artwork', () => {
    engine = make(4)
    host.put('a', 100)
    host.put('b', 1500)
    engine.sync([pet('a', { idle: 'a', walk: 'a', play: 'a' }), pet('b', { idle: 'p', wag: 'p' })])
    vi.advanceTimersByTime(40 * MIN)
    const i = host.plays.findIndex((p, k) => p.petId === 'b' && p.behavior === 'wag' && host.plays[k + 1]?.petId === 'a' && host.plays[k + 1]?.behavior === 'play')
    expect(i).toBeGreaterThanOrEqual(0)
    // They face each other.
    expect(host.plays[i]?.facing).toBe(host.plays[i + 1]?.facing === 'right' ? 'left' : 'right')
  })

  /** Minutes spent on each behaviour by one pet over a stretch of time. */
  function minutesOf(spec: Partial<Record<Behavior, 'p' | 'a'>>, settings: Partial<PetBehaviorSettings>, minutes: number, quiet: { from: string; to: string } | null = null) {
    engine?.dispose()
    host = new FakeHost()
    engine = make(9)
    engine.setActivity({ autonomous: true, sleepWhenAway: true, awayMinutes: 5, pauseInFullscreen: true, quietHours: quiet })
    host.put('cat', 500)
    engine.sync([pet('cat', spec, settings, 'calm')])
    const counts = new Map<Behavior, number>()
    for (let i = 0; i < minutes; i++) {
      vi.advanceTimersByTime(MIN)
      const b = host.last('cat') as Behavior
      counts.set(b, (counts.get(b) ?? 0) + 1)
    }
    engine.dispose()
    return (b: Behavior) => (counts.get(b) ?? 0) / minutes
  }

  it('during quiet hours pets stay calm: no running, much less walking and playing', () => {
    const spec = { idle: 'a', walk: 'a', play: 'a', run: 'a', sit: 'p' } as const
    const normal = minutesOf(spec, {}, 90)
    const quiet = minutesOf(spec, {}, 90, { from: '13:00', to: '18:00' })
    expect(quiet('run')).toBe(0)
    expect(quiet('walk') + quiet('play')).toBeLessThan((normal('walk') + normal('play')) * 0.6)
  })

  it('with routines off there is no bedtime; favourites come up more often', () => {
    vi.setSystemTime(new Date(2026, 11, 16, 2, 0))
    const spec = { idle: 'p', sit: 'p', sleep: 'p', groom: 'p' } as const
    const bed = { bedtime: { from: '22:00', to: '07:00' } }
    const withRoutine = minutesOf(spec, bed, 240)
    vi.setSystemTime(new Date(2026, 11, 16, 2, 0))
    const without = minutesOf(spec, { ...bed, routines: false }, 240)
    expect(withRoutine('sleep')).toBeGreaterThan(without('sleep') + 0.2)
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0))
    const plain = minutesOf(spec, { routines: false }, 240)
    vi.setSystemTime(new Date(2026, 11, 16, 12, 0))
    const fav = minutesOf(spec, { routines: false, favorites: ['groom'] }, 240)
    expect(fav('groom')).toBeGreaterThan(plain('groom'))
  })

  it('toys: a pet with its own walking animation runs to the toy and plays with it, following it as it moves', () => {
    engine = make(7)
    host.put('dog', 200)
    engine.sync([pet('dog', { idle: 'a', walk: 'a', run: 'a', play: 'a' })])
    vi.advanceTimersByTime(3000)
    host.toy = { displayKey: 'd1', x: 1500, fast: true }
    engine.playChanged()
    expect(host.last('dog')).toBe('run')
    vi.advanceTimersByTime(1500)
    host.toy.x = 1700 // the dot moved on
    vi.advanceTimersByTime(10_000)
    const x = host.frames.get('dog')!.bounds.x
    expect(Math.abs(x + 100 - host.toy.x)).toBeLessThan(260)
    expect(host.touches).toContain('dog')
    expect(host.played('dog').has('play')).toBe(true)
    // Put away: it stops chasing and carries on as usual.
    host.toy = null
    engine.playChanged()
    const touches = host.touches.length
    vi.advanceTimersByTime(60_000)
    expect(host.touches.length).toBe(touches)
  })

  it('toys: a photo-only pet never moves to the toy, it turns to watch it; a pet on another display ignores it', () => {
    engine = make(2)
    host.put('cat', 900)
    host.put('far', 300, 'd2', { x: 1920, y: 0, width: 1920, height: 1040 })
    engine.sync([pet('cat', { idle: 'p', look: 'p' }), pet('far', { idle: 'a', walk: 'a', play: 'a' })])
    host.toy = { displayKey: 'd1', x: 200, fast: false }
    engine.playChanged()
    vi.advanceTimersByTime(20_000)
    expect(host.xs.get('cat')).toBeUndefined()
    expect(host.plays.filter((p) => p.petId === 'cat' && p.behavior === 'look').every((p) => p.facing === 'left')).toBe(true)
    expect(host.played('cat').has('look')).toBe(true)
    expect(host.touches).not.toContain('far')
  })

  it('toys: a pet told to stay in one place only watches; paused pets ignore toys', () => {
    engine = make(4)
    host.put('dog', 200)
    engine.sync([pet('dog', { idle: 'a', walk: 'a', play: 'a' }, { roam: false })])
    host.toy = { displayKey: 'd1', x: 1600, fast: false }
    engine.playChanged()
    vi.advanceTimersByTime(20_000)
    expect(host.xs.get('dog')).toBeUndefined()
    engine.setPaused(true)
    const before = host.plays.length
    engine.playChanged()
    vi.advanceTimersByTime(20_000)
    expect(host.plays.length).toBe(before)
  })
})
