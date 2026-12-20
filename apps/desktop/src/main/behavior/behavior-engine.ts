import {
  ONE_SHOT,
  behaviorWeights,
  canDo,
  durationFor,
  moveSpeed,
  pickWeighted,
  resolveBehaviorAsset,
  routineAt,
  stepToward,
  walkRange,
  walkTarget,
  type ClipInfo,
  type RoutineState,
} from '@mypet/desktop-overlay'
import {
  movementOf,
  type ActivitySettings,
  type Behavior,
  type PetBehaviorSettings,
  type PetMovement,
  type PetProfile,
  type Point,
  type Rect,
  type VisualModel,
} from '@mypet/shared-types'

/**
 * The behaviour engine: each pet on the desktop decides what to do next from its personality,
 * activity level, routine and the artwork it has. It never uses another animal's artwork, and it
 * moves a pet's window across the screen only when the pet has its own walking animation (or the
 * user allowed a photo-only pet to glide). It has no Electron dependencies so it can be tested.
 */

export type Facing = 'left' | 'right'

/** Where a pet's window is: its bounds and the work area of its display. */
export interface PetFrame {
  bounds: Rect
  area: Rect
  displayKey: string
}

/** What the engine needs from the pet windows. */
export interface EngineHost {
  /** Show a behaviour; false if the pet isn't showing. */
  play(petId: string, play: { behavior: Behavior; facing?: Facing; once?: boolean }): boolean
  effect(petId: string, effect: 'hearts'): void
  setMoving(petId: string, moving: boolean): void
  /** Null when the pet isn't on screen or is being dragged. */
  frame(petId: string): PetFrame | null
  /** Move the window's left edge, keeping its height on screen. */
  moveX(petId: string, x: number): void
  /** Remember where the pet is now (after a walk). */
  saveSpot(petId: string): void
  cursor(): Point
  /** A toy or laser dot the pets can chase (its centre x on a display), if one is out. */
  plaything?(): { displayKey: string; x: number; fast: boolean } | null
  /** A pet reached the toy. */
  touched?(petId: string): void
}

export interface EnginePet {
  id: string
  profile: Pick<PetProfile, 'personality' | 'activityLevel' | 'restingSpot'>
  settings: PetBehaviorSettings
  model: VisualModel
}

export interface EngineOptions {
  rng?: () => number
  /** Local time, for routines. */
  clock?: () => Date
  /** Speeds up decisions (development and automated tests only; 1 in the packaged app). */
  timeScale?: number
  /** Movement step while walking. */
  tickMs?: number
  log?: (message: string, meta?: Record<string, unknown>) => void
}

/** Why the pet is doing what it's doing. Reactions and commands outrank its own choices. */
type Mode = 'free' | 'command' | 'reaction' | 'away'

interface Walk {
  x: number
  target: number
  speed: number
  started: number
}

interface Brain {
  pet: EnginePet
  abilities: Set<Behavior>
  movement: PetMovement
  /** Has its own walking animation (walks even when "walk around" is off, if asked to). */
  hasWalk: boolean
  current: Behavior
  facing: Facing
  mode: Mode
  timer: ReturnType<typeof setTimeout> | null
  walk: Walk | null
  hover: boolean
  held: boolean
  /** When it last went to say hello to another pet (Date.now()). */
  lastGreet: number
  /** Walking towards the toy (the target follows it). */
  chasing: boolean
}

const MAX_WALK_MS = 30_000
/** At least this long between one pet's visits to another. */
const GREET_GAP_MS = 4 * 60_000
const PET_WINDOW_MARGIN = 12

export class BehaviorEngine {
  private readonly brains = new Map<string, Brain>()
  private focus = false
  private activity: ActivitySettings = { autonomous: true, sleepWhenAway: true, awayMinutes: 5, pauseInFullscreen: true, quietHours: null }
  private paused = false
  private away = false
  private ticker: ReturnType<typeof setInterval> | null = null
  private lastTick = 0
  private readonly rng: () => number
  private readonly clock: () => Date
  private readonly timeScale: number
  private readonly tickMs: number

  constructor(
    private readonly host: EngineHost,
    private readonly opts: EngineOptions = {},
  ) {
    this.rng = opts.rng ?? Math.random
    this.clock = opts.clock ?? (() => new Date())
    this.timeScale = Math.max(1, opts.timeScale ?? 1)
    this.tickMs = opts.tickMs ?? 33
  }

  // ---- state --------------------------------------------------------------------------------

  /** What each pet is doing (for diagnostics and tests). */
  snapshot(): { petId: string; behavior: Behavior; mode: Mode; walking: boolean }[] {
    return [...this.brains.values()].map((b) => ({ petId: b.pet.id, behavior: b.current, mode: b.mode, walking: !!b.walk }))
  }

  /** Exactly these pets are on the desktop now. */
  sync(pets: EnginePet[]): void {
    const wanted = new Set(pets.map((p) => p.id))
    for (const [id, b] of this.brains) {
      if (wanted.has(id)) continue
      this.stopWalk(b, false)
      this.clearTimer(b)
      this.brains.delete(id)
    }
    for (const p of pets) {
      const existing = this.brains.get(p.id)
      if (existing) this.update(existing, p)
      else this.add(p)
    }
    this.updateTicker()
  }

  private add(pet: EnginePet): void {
    const b: Brain = {
      pet,
      abilities: new Set(),
      movement: 'stays',
      hasWalk: false,
      current: 'idle',
      facing: 'right',
      mode: 'free',
      timer: null,
      walk: null,
      hover: false,
      held: false,
      lastGreet: Date.now(), chasing: false,
    }
    this.refresh(b)
    const idle = pet.model.assets.find((a) => a.key === pet.model.defaultAsset)
    if (idle?.facing === 'left') b.facing = 'left'
    this.brains.set(pet.id, b)
    if (this.away && this.activity.sleepWhenAway) this.goToSleep(b)
    else this.schedule(b, 3000 + this.rng() * 5000)
  }

  private update(b: Brain, pet: EnginePet): void {
    b.pet = pet
    this.refresh(b)
    if (b.walk && !this.canWalk(b, b.mode === 'command')) this.arrive(b)
    if (!b.walk && b.current !== 'idle' && !canDo(b.current, b.abilities, 'walks') && b.current !== 'petted' && b.current !== 'held') {
      this.show(b, 'idle')
      if (b.mode === 'free') this.schedule(b, 2000 + this.rng() * 4000)
    }
    if (!this.decisionsAllowed()) this.calmDown(b)
  }

  private refresh(b: Brain): void {
    const m = b.pet.model
    b.abilities = new Set(Object.keys(m.behaviors) as Behavior[])
    b.movement = movementOf(m, b.pet.settings)
    b.hasWalk = movementOf(m, { roam: true, glideWhenNoWalk: false }) === 'walks'
  }

  setActivity(activity: ActivitySettings): void {
    const was = this.activity
    this.activity = { ...activity }
    if (was.autonomous && !activity.autonomous) for (const b of this.brains.values()) this.calmDown(b)
    if (!was.autonomous && activity.autonomous) for (const b of this.brains.values()) if (b.mode === 'free') this.schedule(b, 2000 + this.rng() * 3000)
    if (this.away && was.sleepWhenAway && !activity.sleepWhenAway) this.setAway(false, true)
  }

  /** The screen is locked or the computer is going to sleep: stop everything until it's back. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return
    this.paused = paused
    for (const b of this.brains.values()) {
      if (paused) {
        this.stopWalk(b, true)
        this.clearTimer(b)
      } else if (b.mode !== 'away') {
        b.mode = 'free'
        this.schedule(b, 2000 + this.rng() * 3000)
      }
    }
    this.updateTicker()
  }

  /** You've been away from the keyboard and mouse for a while (or are back). */
  setAway(away: boolean, force = false): void {
    if (away === this.away && !force) return
    this.away = away
    for (const b of this.brains.values()) {
      if (away && this.activity.sleepWhenAway) this.goToSleep(b)
      else if (!away && b.mode === 'away') this.wakeUp(b)
    }
  }

  /** Stop every walk where it is (e.g. the pets were just put back on screen). */
  stopWalking(): void {
    for (const b of this.brains.values()) if (b.walk) this.arrive(b, false)
  }

  dispose(): void {
    for (const b of this.brains.values()) {
      this.clearTimer(b)
      b.walk = null
    }
    this.brains.clear()
    this.updateTicker()
  }

  // ---- pointer reactions --------------------------------------------------------------------

  hover(petId: string, over: boolean): void {
    const b = this.brains.get(petId)
    if (!b || b.hover === over) return
    b.hover = over
    if (over) {
      // Stop so the pet is easy to pick up, and look at you if it can.
      if (b.walk) this.arrive(b)
      if (b.mode === 'away' || b.held) return
      this.clearTimer(b)
      if (b.mode !== 'command' && b.mode !== 'reaction') {
        b.mode = 'reaction'
        this.show(b, b.pet.settings.reactToMouse && b.abilities.has('look') ? 'look' : 'idle')
      }
    } else if (!b.held && b.mode !== 'away' && b.mode !== 'command') {
      this.finishReaction(b, 1500 + this.rng() * 2500)
    }
  }

  held(petId: string, on: boolean): void {
    const b = this.brains.get(petId)
    if (!b || b.held === on) return
    b.held = on
    this.stopWalk(b, false)
    this.clearTimer(b)
    if (on) {
      // A quick click isn't a pick-up: show "held" only once it lasts a moment.
      b.mode = 'reaction'
      this.after(b, 250, () => this.show(b, 'held'))
    } else {
      this.show(b, 'idle')
      this.finishReaction(b, 2000 + this.rng() * 2000)
    }
  }

  petted(petId: string): void {
    const b = this.brains.get(petId)
    if (!b || !b.pet.settings.reactToMouse || b.held) return
    this.host.effect(petId, 'hearts')
    if (b.mode === 'command') return
    this.stopWalk(b, true)
    this.clearTimer(b)
    b.mode = 'reaction'
    this.show(b, 'petted')
    this.after(b, 3500 + this.rng() * 2000, () => this.finishReaction(b, 0))
  }

  poke(petId: string): void {
    const b = this.brains.get(petId)
    if (!b || !b.pet.settings.reactToMouse || b.held || b.mode === 'command') return
    const reaction = (['jump', 'play', 'wag', 'look'] as const).find((x) => b.abilities.has(x))
    if (!reaction) return
    this.stopWalk(b, true)
    this.clearTimer(b)
    b.mode = 'reaction'
    this.show(b, reaction)
    this.after(b, this.lengthOf(b, reaction, true), () => this.finishReaction(b, 0))
  }

  /** After a reaction: look at the mouse while it's still over the pet, otherwise carry on. */
  private finishReaction(b: Brain, delay: number): void {
    const go = (): void => {
      if (b.hover) {
        this.show(b, b.pet.settings.reactToMouse && b.abilities.has('look') ? 'look' : 'idle')
        return
      }
      b.mode = 'free'
      if (b.current !== 'idle') this.show(b, 'idle')
      this.schedule(b, 2000 + this.rng() * 4000)
    }
    if (delay > 0) this.after(b, delay, go)
    else go()
  }

  // ---- commands (the pet's menu, previews) ----------------------------------------------------

  /**
   * Do a behaviour now, for `ms` or its natural length. Walking moves the pet only if it has its
   * own walking animation (or may glide); otherwise it plays in place. False if it isn't showing.
   */
  command(petId: string, behavior: Behavior, ms?: number): boolean {
    const b = this.brains.get(petId)
    if (!b || !this.host.frame(petId)) return false
    this.stopWalk(b, true)
    this.clearTimer(b)
    b.mode = 'command'
    const done = (): void => {
      b.mode = this.away && this.activity.sleepWhenAway ? 'away' : 'free'
      if (b.mode === 'away') return this.goToSleep(b)
      this.show(b, 'idle')
      this.schedule(b, 3000 + this.rng() * 4000)
    }
    if ((behavior === 'walk' || behavior === 'run') && this.canWalk(b, true) && this.startWalk(b, behavior, null, done)) return true
    if (!this.host.play(petId, { behavior, facing: b.facing, once: ONE_SHOT.has(behavior) })) return false
    b.current = behavior
    this.after(b, ms ?? this.lengthOf(b, behavior, false), done)
    return true
  }

  /** The pet is saying something (a reminder): it stops and sits, if it can, for a moment. */
  speak(petId: string): void {
    const b = this.brains.get(petId)
    if (!b || this.paused || b.mode === 'away' || b.held) return
    this.command(petId, b.abilities.has('sit') ? 'sit' : 'idle', 6000)
  }

  /** Focus sessions: pets stay calm, as in quiet hours. */
  setFocus(on: boolean): void {
    this.focus = on
  }

  /** Wake a sleeping pet (from its menu). */
  wake(petId: string): void {
    const b = this.brains.get(petId)
    if (!b) return
    if (b.current === 'sleep' || b.current === 'lie') this.wakeUp(b)
  }

  // ---- decisions ----------------------------------------------------------------------------

  private decisionsAllowed(): boolean {
    return this.activity.autonomous && !this.paused
  }

  private routine(b: Brain): RoutineState {
    const d = this.clock()
    const r = routineAt(d.getHours() * 60 + d.getMinutes(), b.pet.settings.bedtime, b.pet.settings.mealtimes, {
      routines: b.pet.settings.routines,
      quietHours: this.activity.quietHours,
    })
    return this.focus ? { ...r, quiet: true } : r
  }

  private decide(b: Brain): void {
    b.timer = null
    if (this.paused || b.hover || b.held || b.mode !== 'free' || b.walk) return
    // A toy the user put out is played with even when pets don't do things on their own.
    if (this.playWith(b)) return
    if (!this.decisionsAllowed()) return
    const { profile } = b.pet
    const cursor = this.followTarget(b)
    if (cursor !== null && this.startWalk(b, 'walk', cursor, () => this.afterWalk(b))) return
    const routine = this.routine(b)
    if (!routine.quiet && this.maybeGreet(b)) return
    const choice = pickWeighted(
      behaviorWeights({
        personality: profile.personality,
        activityLevel: profile.activityLevel,
        abilities: b.abilities,
        movement: b.movement,
        routine,
        previous: b.current,
        favorites: b.pet.settings.favorites,
      }),
      this.rng,
    )
    if (choice === 'walk' || choice === 'run') {
      const toward = profile.personality === 'affectionate' && this.rng() < 0.35 ? this.cursorOnDisplay(b) : null
      if (this.startWalk(b, choice, toward, () => this.afterWalk(b))) return
      return this.doFor(b, 'idle', this.lengthOf(b, 'idle', false))
    }
    // Sleeping pets wake up properly (if they have the artwork for it).
    if ((b.current === 'sleep' || b.current === 'lie') && choice !== 'sleep' && choice !== 'lie') {
      const wake = b.abilities.has('wake') ? 'wake' : b.abilities.has('stretch') ? 'stretch' : null
      if (wake) return this.doFor(b, wake, this.lengthOf(b, wake, true), () => this.doFor(b, choice, this.lengthOf(b, choice, false)))
    }
    this.doFor(b, choice, this.lengthOf(b, choice, false))
  }

  // ---- toys ----------------------------------------------------------------------------------

  /** A toy was put out or taken away: free pets on its display react straight away. */
  playChanged(): void {
    for (const b of this.brains.values()) {
      if (b.chasing && b.walk) this.arrive(b, true)
      if (b.mode === 'free' && !b.walk && !b.hover && !b.held && !this.paused) {
        this.clearTimer(b)
        this.decide(b)
      }
    }
  }

  private toyFor(b: Brain): { x: number; fast: boolean } | null {
    const toy = this.host.plaything?.()
    const f = this.host.frame(b.pet.id)
    return toy && f && toy.displayKey === f.displayKey ? toy : null
  }

  /**
   * Chase the toy with the pet's own artwork: walk or run to it if the pet can move (its own walking
   * animation, or gliding allowed, and not told to stay in one place); otherwise just turn to watch it.
   * At the toy it plays (if it has a play animation), or looks, or stands facing it.
   */
  /** Where the pet's window should go to reach the toy: its front at the toy, inside its display. */
  private chaseTarget(f: PetFrame, toyX: number): number {
    const centre = f.bounds.x + f.bounds.width / 2
    const dir = toyX >= centre ? 1 : -1
    const left = toyX - f.bounds.width / 2 - dir * f.bounds.width * 0.3
    return Math.min(f.area.x + f.area.width - f.bounds.width, Math.max(f.area.x, left))
  }

  private playWith(b: Brain): boolean {
    const toy = this.toyFor(b)
    const f = this.host.frame(b.pet.id)
    if (!toy || !f) return false
    const target = this.chaseTarget(f, toy.x)
    const close = Math.abs(target - f.bounds.x) < 12
    const mobile = b.pet.settings.roam && this.canWalk(b, true)
    if (!close && mobile) {
      b.chasing = true
      const ok = this.startWalk(
        b,
        toy.fast ? 'run' : 'walk',
        null,
        () => {
          b.chasing = false
          this.atToy(b)
        },
        target,
      )
      if (ok) return true
      b.chasing = false
    }
    this.atToy(b)
    return true
  }

  private atToy(b: Brain): void {
    b.mode = 'free'
    const toy = this.toyFor(b)
    const f = this.host.frame(b.pet.id)
    if (!toy || !f) return this.schedule(b, 500)
    b.facing = toy.x >= f.bounds.x + f.bounds.width / 2 ? 'right' : 'left'
    if (Math.abs(this.chaseTarget(f, toy.x) - f.bounds.x) < f.bounds.width * 0.25) this.host.touched?.(b.pet.id)
    const what = (['play', 'look', 'sit'] as const).find((x) => b.abilities.has(x)) ?? 'idle'
    this.doFor(b, what, what === 'play' ? 1800 + this.rng() * 1500 : 1200 + this.rng() * 800)
  }

  // ---- pets together ------------------------------------------------------------------------

  /**
   * Now and then a pet walks over to another pet on the same display and they say hello (each
   * with its own artwork: playing, wagging or looking). Not too often, and only when both are free.
   */
  private maybeGreet(b: Brain): boolean {
    if (b.movement === 'stays' || Date.now() - b.lastGreet < GREET_GAP_MS / this.timeScale || this.rng() > 0.25) return false
    const f = this.host.frame(b.pet.id)
    if (!f) return false
    const free = (o: Brain): boolean => o !== b && o.mode === 'free' && !o.walk && !o.hover && !o.held && o.current !== 'sleep'
    let best: { o: Brain; x: number } | null = null
    for (const o of this.brains.values()) {
      if (!free(o)) continue
      const of = this.host.frame(o.pet.id)
      if (!of || of.displayKey !== f.displayKey) continue
      const x = of.bounds.x + of.bounds.width / 2
      if (Math.abs(x - (f.bounds.x + f.bounds.width / 2)) < f.bounds.width * 1.4) continue
      if (!best || this.rng() < 0.5) best = { o, x }
    }
    if (!best) return false
    const other = best.o
    b.lastGreet = Date.now()
    return this.startWalk(b, 'walk', best.x, () => this.greet(b, other))
  }

  private greet(b: Brain, o: Brain): void {
    b.mode = 'free'
    const hello = (x: Brain): Behavior => (['play', 'wag', 'look', 'sit'] as const).find((g) => x.abilities.has(g)) ?? 'idle'
    const fb = this.host.frame(b.pet.id)
    const fo = this.host.frame(o.pet.id)
    if (fb && fo) {
      b.facing = fo.bounds.x > fb.bounds.x ? 'right' : 'left'
      if (o.mode === 'free' && !o.walk && !o.hover && !o.held && o.current !== 'sleep' && this.brains.get(o.pet.id) === o) {
        o.facing = b.facing === 'right' ? 'left' : 'right'
        o.lastGreet = Date.now()
        const what = hello(o)
        this.doFor(o, what, Math.min(8000, this.lengthOf(o, what, true)))
      }
    }
    const what = hello(b)
    this.doFor(b, what, Math.min(8000, this.lengthOf(b, what, true)))
  }

  private doFor(b: Brain, behavior: Behavior, ms: number, then?: () => void): void {
    this.show(b, behavior)
    this.after(b, ms, () => {
      if (then) then()
      else this.decide(b)
    })
  }

  private afterWalk(b: Brain): void {
    b.mode = 'free'
    // Settle after a walk: stand, sit or look around for a bit.
    const settle = (['idle', 'sit', 'look'] as const).filter((x) => canDo(x, b.abilities, b.movement))
    const pick = settle[Math.floor(this.rng() * settle.length)] ?? 'idle'
    this.doFor(b, pick, this.lengthOf(b, pick, false))
  }

  /** Follow the mouse: where to walk, if it's on this display and far enough away. */
  private followTarget(b: Brain): number | null {
    if (!b.pet.settings.followMouse || b.movement === 'stays') return null
    const x = this.cursorOnDisplay(b)
    const f = this.host.frame(b.pet.id)
    if (x === null || !f) return null
    return Math.abs(x - (f.bounds.x + f.bounds.width / 2)) > f.bounds.width * 1.5 ? x : null
  }

  private cursorOnDisplay(b: Brain): number | null {
    const f = this.host.frame(b.pet.id)
    if (!f) return null
    const c = this.host.cursor()
    const a = f.area
    return c.x >= a.x && c.x < a.x + a.width && c.y >= a.y && c.y < a.y + a.height ? c.x : null
  }

  /** How long a behaviour lasts, using its artwork's real length. */
  private lengthOf(b: Brain, behavior: Behavior, once: boolean): number {
    const model = b.pet.model
    const key = resolveBehaviorAsset(model, behavior).key
    const a = model.assets.find((x) => x.key === key)
    const clip: ClipInfo | null = a ? { kind: a.kind, frames: a.urls.length, fps: a.fps, speed: a.speed } : null
    const ms = durationFor(behavior, clip, { activityLevel: b.pet.profile.activityLevel, routine: this.routine(b) }, this.rng)
    return once ? Math.min(ms, 12_000) : ms
  }

  // ---- sleeping while you're away -----------------------------------------------------------

  private goToSleep(b: Brain): void {
    if (b.held) return
    this.stopWalk(b, true)
    this.clearTimer(b)
    b.mode = 'away'
    const bed = (['sleep', 'lie'] as const).find((x) => b.abilities.has(x))
    this.show(b, bed ?? 'idle')
  }

  private wakeUp(b: Brain): void {
    this.clearTimer(b)
    b.mode = 'free'
    const wake = b.abilities.has('wake') ? 'wake' : b.abilities.has('stretch') ? 'stretch' : null
    if (wake && (b.current === 'sleep' || b.current === 'lie')) {
      b.mode = 'reaction'
      this.show(b, wake)
      this.after(b, this.lengthOf(b, wake, true), () => this.finishReaction(b, 0))
      return
    }
    this.show(b, 'idle')
    this.schedule(b, 2000 + this.rng() * 3000)
  }

  /** Autonomous behaviour was turned off: stand still in the idle pose. */
  private calmDown(b: Brain): void {
    if (b.mode === 'command' || b.mode === 'away' || b.held) return
    this.stopWalk(b, true)
    this.clearTimer(b)
    b.mode = 'free'
    if (b.current !== 'idle') this.show(b, 'idle')
  }

  // ---- walking ------------------------------------------------------------------------------

  private canWalk(b: Brain, commanded: boolean): boolean {
    if (b.movement !== 'stays') return true
    return commanded && (b.hasWalk || b.pet.settings.glideWhenNoWalk)
  }

  /** Walk (or run) to a spot: `exact` if given, otherwise a spot chosen near `toward` or at random. */
  private startWalk(b: Brain, how: 'walk' | 'run', toward: number | null, done: () => void, exact: number | null = null): boolean {
    const f = this.host.frame(b.pet.id)
    if (!f) return false
    const run = how === 'run' && b.abilities.has('run')
    const range = walkRange(f.area, f.bounds.width, b.pet.profile.restingSpot)
    const avoid: number[] = []
    for (const o of this.brains.values()) {
      if (o === b) continue
      const of = this.host.frame(o.pet.id)
      if (of && of.displayKey === f.displayKey) avoid.push(o.walk ? o.walk.target : of.bounds.x)
    }
    const target = exact ?? walkTarget(f.bounds.x, f.bounds.width, range, this.rng, { toward, avoid })
    if (target === null) return false
    const walks = b.hasWalk
    const height = Math.max(20, f.bounds.height - PET_WINDOW_MARGIN)
    b.facing = target > f.bounds.x ? 'right' : 'left'
    const behavior: Behavior = run ? 'run' : 'walk'
    if (!this.host.play(b.pet.id, { behavior, facing: b.facing })) return false
    b.current = behavior
    b.walk = { x: f.bounds.x, target, speed: moveSpeed(height, run ? 'run' : walks ? 'walk' : 'glide', b.pet.settings.walkSpeed), started: Date.now() }
    this.walkDone.set(b, done)
    this.host.setMoving(b.pet.id, true)
    this.updateTicker()
    return true
  }

  private readonly walkDone = new WeakMap<Brain, () => void>()

  private tick(): void {
    const now = Date.now()
    const dt = Math.min(100, now - this.lastTick)
    this.lastTick = now
    for (const b of this.brains.values()) {
      const w = b.walk
      if (!w) continue
      const f = this.host.frame(b.pet.id)
      if (!f || b.held) {
        this.arrive(b, false)
        continue
      }
      // Something else moved the window (a display change): carry on from where it is.
      if (Math.abs(f.bounds.x - Math.round(w.x)) > 3) w.x = f.bounds.x
      if (b.chasing) {
        const toy = this.toyFor(b)
        if (!toy) {
          this.arrive(b)
          continue
        }
        w.target = this.chaseTarget({ ...f, bounds: { ...f.bounds, x: Math.round(w.x) } }, toy.x)
        const facing: Facing = w.target > w.x ? 'right' : 'left'
        if (facing !== b.facing && Math.abs(w.target - w.x) > 4) {
          b.facing = facing
          this.host.play(b.pet.id, { behavior: b.current, facing })
        }
      }
      const step = stepToward(w.x, w.target, w.speed, dt)
      w.x = step.x
      this.host.moveX(b.pet.id, Math.round(w.x))
      if (step.done || now - w.started > MAX_WALK_MS) this.arrive(b)
    }
  }

  /** Reached the target, was stopped or gave up: save the spot and carry on with what's next. */
  private arrive(b: Brain, save = true): void {
    const done = this.walkDone.get(b)
    this.stopWalk(b, save)
    if (done) done()
  }

  private stopWalk(b: Brain, save: boolean): void {
    if (!b.walk) return
    b.walk = null
    b.chasing = false
    this.walkDone.delete(b)
    this.host.setMoving(b.pet.id, false)
    if (save) this.host.saveSpot(b.pet.id)
    if (b.current === 'walk' || b.current === 'run') this.show(b, 'idle')
    this.updateTicker()
  }

  private updateTicker(): void {
    const walking = [...this.brains.values()].some((b) => b.walk)
    if (walking && !this.ticker) {
      this.lastTick = Date.now()
      this.ticker = setInterval(() => this.tick(), this.tickMs)
    } else if (!walking && this.ticker) {
      clearInterval(this.ticker)
      this.ticker = null
    }
  }

  // ---- helpers ------------------------------------------------------------------------------

  private show(b: Brain, behavior: Behavior): void {
    b.current = behavior
    this.host.play(b.pet.id, { behavior, facing: b.facing, once: ONE_SHOT.has(behavior) })
  }

  private schedule(b: Brain, ms: number): void {
    this.after(b, ms, () => this.decide(b))
  }

  private after(b: Brain, ms: number, fn: () => void): void {
    this.clearTimer(b)
    b.timer = setTimeout(() => {
      b.timer = null
      if (this.brains.get(b.pet.id) !== b || this.paused) return
      fn()
    }, Math.max(50, ms / this.timeScale))
  }

  private clearTimer(b: Brain): void {
    if (b.timer) clearTimeout(b.timer)
    b.timer = null
  }
}
