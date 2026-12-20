import { app, BrowserWindow, screen, type Display, type Rectangle, type WebContents } from 'electron'
import {
  DEFAULT_X_NORM,
  DEFAULT_Y_NORM,
  anchorOfRect,
  displayKeyOf,
  dragPosition,
  normalizedFromAnchor,
  placePetWindow,
  stageSize,
  resizeKeepingAnchor,
  resolveDisplay,
  stepScale,
  windowSizeForPet,
  type DisplayLike,
} from '@mypet/desktop-overlay'
import type { PlacementRepository } from '@mypet/database'
import {
  IPC,
  type DisplayInfo,
  type HitTestMode,
  type OverlayInit,
  type PerformanceProfile,
  type OverlayUpdate,
  type PetPlacement,
  type Point,
  type Rect,
  type Settings,
  type Size,
} from '@mypet/shared-types'
import { loadPage } from '../pages'
import type { Logger } from '../logger'
import type { PetVisual } from '../services/pet-service'

const DRAG_INTERVAL_MS = 16
const SHOW_FALLBACK_MS = 4000
const RELAYOUT_DEBOUNCE_MS = 300
const MAX_RENDERER_RESTARTS = 3

interface DragState {
  timer: NodeJS.Timeout
  offset: Point
  size: Size
}

interface PetWindow {
  petId: string
  win: BrowserWindow
  visual: PetVisual
  hover: boolean
  drag: DragState | null
  ready: boolean
  restarts: number
}

/** Pointer activity on a pet, for the behaviour engine. */
export interface PetWindowEvents {
  hover(petId: string, over: boolean): void
  held(petId: string, on: boolean): void
  petted(petId: string): void
  poke(petId: string): void
}

export interface PetWindowDeps {
  preload: string
  placements: PlacementRepository
  settings: () => Settings
  hitTestMode: HitTestMode
  log: Logger
  onPlacementChanged: (placement: PetPlacement) => void
  onContextMenu: (petId: string, win: BrowserWindow) => void
  /** A pet window was shown (Desktop Only mode places it behind other windows). */
  onShown: (petId: string, win: BrowserWindow) => void
  events: PetWindowEvents
  /** The performance preset in effect. */
  perf: () => PerformanceProfile
}

interface ScreenDisplay extends DisplayLike {
  id: number
  label: string
  scaleFactor: number
}

/** Desktop Only mode replaces "keep on top". */
const onTop = (s: Settings): boolean => s.display.alwaysOnTop && !s.display.desktopOnly

const toRect = (r: Rectangle): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height })

/**
 * Owns the small transparent windows that show pets on the desktop. Each window is exactly as
 * big as the pet plus a small margin, has no frame, shadow or taskbar entry, and lets clicks on
 * its transparent pixels fall through to whatever is underneath.
 */
export class PetWindowManager {
  private readonly pets = new Map<string, PetWindow>()
  private relayoutTimer: NodeJS.Timeout | null = null

  constructor(private readonly deps: PetWindowDeps) {
    const schedule = (): void => this.scheduleRelayout()
    screen.on('display-added', schedule)
    screen.on('display-removed', schedule)
    screen.on('display-metrics-changed', schedule)
  }

  // ---- displays -------------------------------------------------------------------------

  displays(): ScreenDisplay[] {
    const primaryId = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d: Display, i) => ({
      id: d.id,
      key: displayKeyOf(d.id, d.bounds),
      label: d.label || `Display ${i + 1}`,
      primary: d.id === primaryId,
      scaleFactor: d.scaleFactor,
      bounds: toRect(d.bounds),
      workArea: toRect(d.workArea),
    }))
  }

  displayInfo(): DisplayInfo[] {
    return this.displays().map((d, i) => ({
      key: d.key,
      label: `${i + 1}. ${d.label} — ${d.bounds.width}×${d.bounds.height}${d.primary ? ' (main display)' : ''}`,
      primary: d.primary,
      scaleFactor: d.scaleFactor,
      bounds: d.bounds,
      workArea: d.workArea,
    }))
  }

  private displayMatching(bounds: Rect): ScreenDisplay {
    const match = screen.getDisplayMatching(bounds)
    const all = this.displays()
    return all.find((d) => d.id === match.id) ?? resolveDisplay(all, null)
  }

  private sizeFor(visual: PetVisual, scale: number): Size {
    return windowSizeForPet(stageSize(visual.model.box, scale))
  }

  private boundsFor(visual: PetVisual, placement: PetPlacement): Rect {
    const size = this.sizeFor(visual, placement.scale)
    const display = resolveDisplay(this.displays(), placement.displayKey)
    return placePetWindow(display, placement.xNorm, placement.yNorm, size)
  }

  // ---- lifecycle ------------------------------------------------------------------------

  /** Show exactly these pets on the desktop: open, update or close windows to match. */
  sync(visuals: PetVisual[]): void {
    const wanted = new Set(visuals.map((v) => v.pet.id))
    for (const id of [...this.pets.keys()]) if (!wanted.has(id)) this.close(id)
    for (const v of visuals) this.show(v)
  }

  /** Show one pet on the desktop, or refresh its artwork if it is already there. */
  show(visual: PetVisual): void {
    const existing = this.pets.get(visual.pet.id)
    if (existing && !existing.win.isDestroyed()) {
      const changed = JSON.stringify(existing.visual.model) !== JSON.stringify(visual.model) || existing.visual.pet.name !== visual.pet.name
      existing.visual = visual
      if (changed) {
        const placement = this.deps.placements.get(visual.pet.id)
        if (!existing.drag) {
          const current = toRect(existing.win.getBounds())
          existing.win.setBounds(resizeKeepingAnchor(current, this.sizeFor(visual, placement.scale), this.displayMatching(current).workArea))
        }
        this.sendUpdate(existing, { model: visual.model, scale: placement.scale, name: visual.pet.name })
      }
      if (this.deps.settings().display.petVisible && existing.ready && !existing.win.isVisible()) {
        existing.win.showInactive()
        this.deps.onShown(existing.petId, existing.win)
      }
      return
    }
    this.create(visual, 0)
  }

  private create(visual: PetVisual, restarts: number): void {
    const settings = this.deps.settings()
    const placement = this.deps.placements.get(visual.pet.id)
    const bounds = this.boundsFor(visual, placement)
    const win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: onTop(settings),
      title: `${visual.pet.name} (desktop pet)`,
      // A tool window on Windows: no taskbar button and no Alt+Tab entry.
      ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: {
        preload: this.deps.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        backgroundThrottling: false,
        // The pet's own sounds play without a click first.
        autoplayPolicy: 'no-user-gesture-required',
        devTools: !app.isPackaged,
      },
    })
    const state: PetWindow = { petId: visual.pet.id, win, visual, hover: false, drag: null, ready: false, restarts }
    this.pets.set(state.petId, state)
    this.applyMouseMode(state)

    // Keep the window title stable (accessibility tools and tests identify pet windows by it).
    win.on('page-title-updated', (e) => e.preventDefault())
    win.on('blur', () => {
      if (state.drag) this.stopDrag(state, true)
    })
    win.on('closed', () => {
      this.clearDrag(state)
      if (this.pets.get(state.petId) === state) this.pets.delete(state.petId)
    })
    win.webContents.on('render-process-gone', (_e, details) => {
      this.deps.log.error('Pet renderer gone', details)
      if (this.pets.get(state.petId) !== state) return
      this.close(state.petId)
      if (state.restarts < MAX_RENDERER_RESTARTS) setTimeout(() => this.create(state.visual, state.restarts + 1), 1000)
    })
    // Show once the renderer has drawn the pet, so the window never flashes empty.
    setTimeout(() => this.reveal(state), SHOW_FALLBACK_MS)
    loadPage(win, 'pet').catch((err) => this.deps.log.error('Failed to load pet window', err))
  }

  private reveal(state: PetWindow): void {
    if (state.win.isDestroyed() || state.win.isVisible()) return
    if (this.deps.settings().display.petVisible) {
      state.win.showInactive()
      this.deps.onShown(state.petId, state.win)
    }
  }

  /** The windows that are showing now. */
  shownWindows(): { petId: string; win: BrowserWindow }[] {
    return [...this.pets.values()].filter((s) => !s.win.isDestroyed() && s.win.isVisible()).map((s) => ({ petId: s.petId, win: s.win }))
  }

  close(petId: string): void {
    const state = this.pets.get(petId)
    if (!state) return
    this.clearDrag(state)
    this.pets.delete(petId)
    if (!state.win.isDestroyed()) state.win.destroy()
  }

  closeAll(): void {
    for (const id of [...this.pets.keys()]) this.close(id)
  }

  get activePetIds(): string[] {
    return [...this.pets.keys()]
  }

  windowOf(petId: string): BrowserWindow | null {
    const w = this.pets.get(petId)?.win
    return w && !w.isDestroyed() ? w : null
  }

  // ---- settings -------------------------------------------------------------------------

  applySettings(settings: Settings): void {
    for (const state of this.pets.values()) {
      if (state.win.isDestroyed()) continue
      state.win.setAlwaysOnTop(onTop(settings))
      if (settings.display.interaction === 'click-through') state.hover = false
      this.applyMouseMode(state)
      this.sendUpdate(state, { interaction: settings.display.interaction })
      if (settings.display.petVisible) {
        if (state.ready && !state.win.isVisible()) {
          state.win.showInactive()
          this.deps.onShown(state.petId, state.win)
        }
      } else if (state.win.isVisible()) {
        state.win.hide()
      }
    }
  }

  /**
   * Interactive mode: the window ignores the mouse except over the pet's visible pixels (the
   * renderer reports hover from forwarded mouse moves). Click-through mode: the mouse always
   * passes through. Where forwarding is unsupported the whole window is interactive.
   */
  private applyMouseMode(state: PetWindow): void {
    if (state.win.isDestroyed()) return
    if (this.deps.settings().display.interaction === 'click-through') {
      state.win.setIgnoreMouseEvents(true)
    } else if (this.deps.hitTestMode === 'window' || state.hover || state.drag) {
      state.win.setIgnoreMouseEvents(false)
    } else {
      state.win.setIgnoreMouseEvents(true, { forward: true })
    }
  }

  /** Ask a pet on the desktop to do something (e.g. preview an animation). False if it isn't showing. */
  play(petId: string, play: NonNullable<OverlayUpdate['play']>): boolean {
    const state = this.showing(petId)
    if (!state) return false
    this.sendUpdate(state, { play })
    return true
  }

  private showing(petId: string): PetWindow | null {
    const state = this.pets.get(petId)
    return state && !state.win.isDestroyed() && state.ready && state.win.isVisible() ? state : null
  }

  effect(petId: string, effect: NonNullable<OverlayUpdate['effect']>): void {
    const state = this.showing(petId)
    if (state) this.sendUpdate(state, { effect })
  }

  sound(petId: string, sound: NonNullable<OverlayUpdate['sound']>): void {
    const state = this.showing(petId)
    if (state) this.sendUpdate(state, { sound })
  }

  setMoving(petId: string, moving: boolean): void {
    const state = this.pets.get(petId)
    if (state) this.sendUpdate(state, { moving })
  }

  /** Stop drawing (screen locked, computer asleep) or start again. */
  setPaused(paused: boolean): void {
    for (const state of this.pets.values()) this.sendUpdate(state, { paused })
  }

  /** Where a pet's window is, for walking. Null while it's hidden or being dragged. */
  frame(petId: string): { bounds: Rect; area: Rect; displayKey: string } | null {
    const state = this.showing(petId)
    if (!state || state.drag) return null
    const bounds = toRect(state.win.getBounds())
    const display = this.displayMatching(bounds)
    return { bounds, area: display.workArea, displayKey: display.key }
  }

  /** Move a pet sideways (walking). Its size and height on screen stay the same. */
  moveX(petId: string, x: number): void {
    const state = this.pets.get(petId)
    if (!state || state.win.isDestroyed() || state.drag) return
    const b = state.win.getBounds()
    if (b.x !== Math.round(x)) state.win.setBounds({ x: Math.round(x), y: b.y, width: b.width, height: b.height })
  }

  /** Remember where a pet is now (after it walked somewhere). */
  saveSpot(petId: string): void {
    const state = this.pets.get(petId)
    if (state && !state.win.isDestroyed() && !state.drag) this.savePosition(state)
  }

  private sendUpdate(state: PetWindow, update: OverlayUpdate): void {
    if (!state.win.isDestroyed()) state.win.webContents.send(IPC.overlayUpdate, update)
  }

  // ---- renderer messages ----------------------------------------------------------------

  findByWebContents(wc: WebContents): PetWindow | undefined {
    for (const s of this.pets.values()) if (!s.win.isDestroyed() && s.win.webContents === wc) return s
    return undefined
  }

  initFor(state: PetWindow): OverlayInit {
    const placement = this.deps.placements.get(state.petId)
    return {
      petId: state.petId,
      name: state.visual.pet.name,
      model: state.visual.model,
      scale: placement.scale,
      opacity: placement.opacity,
      interaction: this.deps.settings().display.interaction,
      hitTestMode: this.deps.hitTestMode,
      perf: this.deps.perf(),
    }
  }

  /** The performance preset changed (or the computer went on or off battery). */
  applyPerformance(): void {
    const perf = this.deps.perf()
    for (const state of this.pets.values()) this.sendUpdate(state, { perf })
  }

  handleReady(state: PetWindow): void {
    state.ready = true
    this.reveal(state)
  }

  handleHover(state: PetWindow, over: boolean): void {
    if (this.deps.settings().display.interaction === 'click-through') return
    if (state.hover === over) return
    state.hover = over
    this.applyMouseMode(state)
    this.deps.events.hover(state.petId, over)
  }

  handlePetted(state: PetWindow): void {
    if (this.deps.settings().display.interaction === 'click-through' || state.drag) return
    this.deps.events.petted(state.petId)
  }

  handlePoke(state: PetWindow): void {
    if (this.deps.settings().display.interaction === 'click-through' || state.drag) return
    this.deps.events.poke(state.petId)
  }

  handleContextMenu(state: PetWindow): void {
    this.deps.onContextMenu(state.petId, state.win)
  }

  handleWheel(state: PetWindow, direction: 1 | -1): void {
    if (state.drag) return
    const current = this.deps.placements.get(state.petId)
    this.setScale(state.petId, stepScale(current.scale, direction))
  }

  // ---- dragging -------------------------------------------------------------------------

  startDrag(state: PetWindow): void {
    if (state.drag || state.win.isDestroyed()) return
    if (this.deps.settings().display.interaction === 'click-through') return
    const cursor = screen.getCursorScreenPoint()
    const b = state.win.getBounds()
    const offset = { x: cursor.x - b.x, y: cursor.y - b.y }
    const size = { width: b.width, height: b.height }
    const timer = setInterval(() => {
      if (state.win.isDestroyed()) return this.clearDrag(state)
      const c = screen.getCursorScreenPoint()
      const area = toRect(screen.getDisplayNearestPoint(c).workArea)
      const next = dragPosition(c, offset, size, area)
      const now = state.win.getBounds()
      if (next.x !== now.x || next.y !== now.y || now.width !== size.width || now.height !== size.height) {
        state.win.setBounds(next)
      }
    }, DRAG_INTERVAL_MS)
    state.drag = { timer, offset, size }
    this.applyMouseMode(state)
    this.deps.events.held(state.petId, true)
  }

  stopDrag(state: PetWindow, persist: boolean): void {
    if (!state.drag) return
    this.clearDrag(state)
    this.applyMouseMode(state)
    if (persist && !state.win.isDestroyed()) this.savePosition(state)
    this.deps.events.held(state.petId, false)
  }

  private clearDrag(state: PetWindow): void {
    if (state.drag) clearInterval(state.drag.timer)
    state.drag = null
  }

  private savePosition(state: PetWindow): void {
    const bounds = toRect(state.win.getBounds())
    const display = this.displayMatching(bounds)
    const { xNorm, yNorm } = normalizedFromAnchor(display.workArea, anchorOfRect(bounds))
    const placement = this.deps.placements.update(state.petId, { displayKey: display.key, xNorm, yNorm })
    this.deps.onPlacementChanged(placement)
  }

  // ---- size, opacity, position ----------------------------------------------------------

  setScale(petId: string, scale: number): PetPlacement {
    const placement = this.deps.placements.update(petId, { scale })
    const state = this.pets.get(petId)
    if (state && !state.win.isDestroyed() && !state.drag) {
      const current = toRect(state.win.getBounds())
      state.win.setBounds(resizeKeepingAnchor(current, this.sizeFor(state.visual, placement.scale), this.displayMatching(current).workArea))
      this.sendUpdate(state, { scale: placement.scale })
    }
    this.deps.onPlacementChanged(placement)
    return placement
  }

  setOpacity(petId: string, opacity: number): PetPlacement {
    const placement = this.deps.placements.update(petId, { opacity })
    const state = this.pets.get(petId)
    if (state) this.sendUpdate(state, { opacity: placement.opacity })
    this.deps.onPlacementChanged(placement)
    return placement
  }

  /** Move a pet to another display, keeping its relative position. */
  setDisplay(petId: string, displayKey: string): PetPlacement {
    const target = this.displays().find((d) => d.key === displayKey)
    if (!target) throw new Error('That display is no longer connected.')
    const placement = this.deps.placements.update(petId, { displayKey: target.key })
    this.place(petId, placement)
    this.deps.onPlacementChanged(placement)
    return placement
  }

  /** Put the pet back at the default spot (bottom right of the main display). Size is kept. */
  resetPosition(petId: string): PetPlacement {
    const placement = this.deps.placements.resetPosition(petId, DEFAULT_X_NORM, DEFAULT_Y_NORM)
    this.place(petId, placement)
    this.deps.onPlacementChanged(placement)
    return placement
  }

  private place(petId: string, placement: PetPlacement): void {
    const state = this.pets.get(petId)
    if (!state || state.win.isDestroyed()) return
    this.clearDrag(state)
    state.win.setBounds(this.boundsFor(state.visual, placement))
  }

  /** Displays were added, removed or rearranged: put every pet back where it belongs. */
  private scheduleRelayout(): void {
    if (this.relayoutTimer) clearTimeout(this.relayoutTimer)
    this.relayoutTimer = setTimeout(() => {
      this.relayoutTimer = null
      for (const state of this.pets.values()) {
        if (state.drag || state.win.isDestroyed()) continue
        state.win.setBounds(this.boundsFor(state.visual, this.deps.placements.get(state.petId)))
      }
    }, RELAYOUT_DEBOUNCE_MS)
  }
}
