import { app, BrowserWindow } from 'electron'
import { PLAY_LABELS, playBounds, playExpired, startPlay, stepPlay, touchPlay, touchesPlay, type PlayKind, type PlayState } from '@mypet/desktop-overlay'
import type { Rect } from '@mypet/shared-types'
import { loadPage } from '../pages'
import type { Logger } from '../logger'

export interface PlayroomDeps {
  log: Logger
  /** Where the pet that is given the toy is: its window, its display's work area and key. */
  frame: (petId: string) => { bounds: Rect; area: Rect; displayKey: string } | null
  /** Pets on that display (window bounds), to see who reached the toy. */
  petsOn: (displayKey: string) => { petId: string; bounds: Rect }[]
  onTop: () => boolean
  /** Desktop Only mode places the toy behind other windows, like the pets. */
  onShown: (win: BrowserWindow) => void
  /** The toy came out or was put away (the engine re-decides, menus refresh). */
  changed: (kind: PlayKind | null, why: string) => void
  /** Frames per second for the toy's movement (the performance preset). */
  fps: () => number
  rng?: () => number
}

/** The transparent margin below a pet's feet inside its window. */
const PET_FOOT_MARGIN = 12

/**
 * One toy at a time on the desktop: a laser dot, a ball, a feather wand, a toy mouse or a butterfly.
 * Its window is tiny, never takes focus and ignores the mouse completely, so clicks go to whatever is
 * underneath. The motion is in `playground.ts`; this class moves the window and puts the toy away
 * when asked, after a while, or when pets must hold still.
 */
export class Playroom {
  private win: BrowserWindow | null = null
  private state: PlayState | null = null
  private timer: NodeJS.Timeout | null = null
  private last = 0
  private readonly rng: () => number
  private readonly touchedAt = new Map<string, number>()

  constructor(private readonly deps: PlayroomDeps) {
    this.rng = deps.rng ?? Math.random
  }

  get kind(): PlayKind | null {
    return this.state?.kind ?? null
  }

  /** For the behaviour engine: where the toy is. */
  plaything(): { displayKey: string; x: number; fast: boolean } | null {
    const s = this.state
    return s ? { displayKey: s.displayKey, x: s.x, fast: s.kind === 'laser' || s.kind === 'mouse' || (s.kind === 'ball' && s.vx !== 0) } : null
  }

  isToyWindow(win: BrowserWindow): boolean {
    return this.win === win
  }

  /** Put a toy out next to this pet. False if the pet isn't on screen. */
  start(kind: PlayKind, petId: string): boolean {
    const f = this.deps.frame(petId)
    if (!f) return false
    this.stop('replaced', false)
    const ground = f.bounds.y + f.bounds.height - PET_FOOT_MARGIN
    this.state = startPlay(kind, f.displayKey, f.area, ground, f.bounds.x + f.bounds.width / 2, Date.now(), this.rng)
    this.open(kind)
    this.last = Date.now()
    this.timer = setInterval(() => this.tick(), Math.round(1000 / Math.max(10, Math.min(30, this.deps.fps()))))
    this.deps.log.info('Toy out', { kind })
    this.deps.changed(kind, 'started')
    return true
  }

  /** Put the toy away (from the menu, the tray, or because pets must hold still). */
  stop(why: string, notify = true): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    const had = this.state
    this.state = null
    this.touchedAt.clear()
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
    if (had) {
      this.deps.log.info('Toy put away', { kind: had.kind, why })
      if (notify) this.deps.changed(null, why)
    }
  }

  /** A pet reached the toy (from the engine): bat the ball, chase the mouse off, move the dot. */
  touched(petId: string): void {
    const s = this.state
    if (!s) return
    const now = Date.now()
    if (now - (this.touchedAt.get(petId) ?? 0) < 700) return
    this.touchedAt.set(petId, now)
    const f = this.deps.frame(petId)
    if (!f || f.displayKey !== s.displayKey || !touchesPlay(s, f.bounds)) return
    touchPlay(s, f.bounds.x + f.bounds.width / 2, now, this.rng)
  }

  settingsChanged(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.setAlwaysOnTop(this.deps.onTop(), 'floating')
      this.deps.onShown(this.win)
    }
  }

  private open(kind: PlayKind): void {
    const s = this.state!
    const b = playBounds(s)
    const win = new BrowserWindow({
      ...b,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: this.deps.onTop(),
      title: `MyPet toy: ${PLAY_LABELS[kind]}`,
      ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: {
        // The toy page needs nothing from the app: no preload, no bridge.
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    })
    this.win = win
    // Never in the way: every click and hover goes to whatever is underneath.
    win.setIgnoreMouseEvents(true)
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    win.webContents.on('render-process-gone', () => this.stop('the toy page stopped'))
    win.once('ready-to-show', () => {
      if (win.isDestroyed() || this.win !== win) return
      win.showInactive()
      this.deps.onShown(win)
    })
    void loadPage(win, 'toy', kind).catch((err) => {
      this.deps.log.warn('Toy page failed to load', err)
      this.stop('the toy page failed to load')
    })
  }

  private tick(): void {
    const s = this.state
    if (!s) return
    const now = Date.now()
    stepPlay(s, now - this.last, now, this.rng)
    this.last = now
    if (playExpired(s, now)) return this.stop('played long enough')
    if (!this.deps.petsOn(s.displayKey).length) return this.stop('no pet on that display')
    const win = this.win
    if (win && !win.isDestroyed()) win.setBounds(playBounds(s))
  }

  dispose(): void {
    this.stop('quitting', false)
  }
}
