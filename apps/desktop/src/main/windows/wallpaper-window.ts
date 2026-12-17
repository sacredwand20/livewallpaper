import { app, BrowserWindow, powerMonitor, screen, type Display, type WebContents } from 'electron'
import { displayKeyOf, stageSize, windowSizeForPet } from '@mypet/desktop-overlay'
import {
  ENVIRONMENTS,
  IPC_WALLPAPER,
  type Point,
  type Rect,
  type WallpaperDisplayState,
  type WallpaperInit,
  type WallpaperPetState,
  type WallpaperProfile,
  type WallpaperScene,
  type WallpaperStatus,
  type WallpaperUpdate,
} from '@mypet/shared-types'
import { BehaviorEngine, type EngineHost, type EnginePet, type PetFrame } from '../behavior/behavior-engine'
import { hwndOf, type DesktopHelper, type HelperEvent } from '../native/desktop-helper'
import { loadPage } from '../pages'
import type { Logger } from '../logger'
import type { WallpaperService } from '../services/wallpaper-service'
import type { PetVisual } from '../services/pet-service'
import type { ActivitySettings, PerformanceProfile, Settings } from '@mypet/shared-types'

const PET_MARGIN = 12
const PREVIEW_KEY = 'preview'
const RESYNC_DEBOUNCE_MS = 600
const MAX_RECOVERIES_PER_MINUTE = 3
const PREVIEW_SIZE = { width: 960, height: 540 }

export interface WallpaperDeps {
  preload: string
  helper: DesktopHelper
  log: Logger
  service: WallpaperService
  settings(): Settings
  /** A pet's artwork and behaviour (null if it has nothing to show). */
  pet(petId: string): { visual: PetVisual; engine: Omit<EnginePet, 'id'> } | null
  timeScale: number
  icon: string
  /** The live wallpaper's state changed (for the app page). */
  onStatus(): void
  /** The performance preset in effect. */
  perf(): PerformanceProfile
}

export interface WallpaperSurface {
  key: string
  win: BrowserWindow
  profileId: string
  preview: boolean
  /** Where it is on the screen, in DIP (the window's content area for a preview). */
  origin: Rect
  /** Taskbar-aware bottom, relative to the surface. */
  floor: number
  scene: WallpaperScene
  pets: Map<string, WallpaperPetState>
  ready: boolean
  /** We are closing it on purpose (not Windows or Explorer). */
  closing: boolean
  pointerSent: boolean
}

/**
 * Live wallpapers: one window per display, placed by the desktop helper in the desktop's
 * wallpaper layer under the icons (Windows), with the user's pets living in it. The wallpaper
 * gets no mouse input of its own, so while it is interactive the helper reports the mouse over the
 * bare desktop and it's passed on. A preview window can show any wallpaper on every system; it's
 * labelled as a preview and never presented as the real wallpaper.
 */
export class WallpaperManager {
  private readonly surfaces = new Map<string, WallpaperSurface>()
  private readonly displayState = new Map<string, Pick<WallpaperDisplayState, 'state' | 'error' | 'layout'>>()
  readonly engine: BehaviorEngine
  private resyncTimer: NodeJS.Timeout | null = null
  private recoveries: number[] = []
  private externalPause = false
  private battery = false
  private pointerWatching = false
  private offHelper: (() => void) | null = null
  private started = false

  constructor(private readonly d: WallpaperDeps) {
    const host: EngineHost = {
      play: (id, play) => this.toPet(id, (s, petId) => this.send(s, { pet: { id: petId, play } })),
      effect: (id, effect) => void this.toPet(id, (s, petId) => this.send(s, { pet: { id: petId, effect } })),
      setMoving: (id, moving) => void this.toPet(id, (s, petId) => this.send(s, { pet: { id: petId, moving } })),
      frame: (id) => this.frame(id),
      moveX: (id, x) =>
        void this.toPet(id, (s, petId) => {
          const p = s.pets.get(petId)
          if (!p) return
          p.rect = { ...p.rect, x: Math.round(x - s.origin.x) }
          this.send(s, { pet: { id: petId, x: p.rect.x } })
        }),
      saveSpot: () => {},
      cursor: () => screen.getCursorScreenPoint(),
    }
    this.engine = new BehaviorEngine(host, { timeScale: d.timeScale })
  }

  get supported(): boolean {
    return process.platform === 'win32' && this.d.helper.available
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.offHelper = this.d.helper.onEvent((e) => this.onHelperEvent(e))
    const later = (): void => this.scheduleResync(true)
    screen.on('display-added', later)
    screen.on('display-removed', later)
    screen.on('display-metrics-changed', later)
    this.battery = safeBattery()
    powerMonitor.on('on-battery', () => ((this.battery = true), this.applyPause()))
    powerMonitor.on('on-ac', () => ((this.battery = false), this.applyPause()))
    // After sleep the desktop may have rebuilt its layers: check the wallpaper is still there.
    powerMonitor.on('resume', () => this.scheduleResync(true))
    this.sync()
  }

  // ---- state ----------------------------------------------------------------------------------

  status(): WallpaperStatus {
    const assigned = this.d.service.repo.assignments()
    const original = this.d.service.original()
    const displays = screen.getAllDisplays().map((disp, i): WallpaperDisplayState => {
      const key = displayKeyOf(disp.id, disp.bounds)
      const st = this.displayState.get(key)
      return {
        key,
        label: `${i + 1}. ${disp.label || `Display ${i + 1}`} — ${disp.bounds.width}×${disp.bounds.height}${disp.id === screen.getPrimaryDisplay().id ? ' (main display)' : ''}`,
        profileId: assigned.get(key) ?? null,
        state: st?.state ?? 'off',
        error: st?.error ?? null,
        layout: st?.layout ?? null,
      }
    })
    return {
      supported: this.supported,
      enabled: this.d.settings().wallpaper.enabled,
      displays,
      original: { saved: !!original, fileName: original?.path ? baseName(original.path) : null, savedAt: original?.savedAt ?? null },
      changedWindowsWallpaper: this.d.service.changedWindowsWallpaper,
      paused: this.paused,
      previewOpen: this.surfaces.has(PREVIEW_KEY),
    }
  }

  private get paused(): boolean {
    return this.externalPause || (this.battery && this.d.settings().wallpaper.pauseOnBattery)
  }

  /** Locked, asleep, paused from the tray or a full-screen app: hold everything still. */
  setPaused(paused: boolean): void {
    this.externalPause = paused
    this.applyPause()
  }

  private applyPause(): void {
    const paused = this.paused
    this.engine.setPaused(paused)
    for (const s of this.surfaces.values()) this.send(s, { paused })
    this.d.onStatus()
  }

  setActivity(activity: ActivitySettings): void {
    this.engine.setActivity(activity)
  }

  setAway(away: boolean): void {
    this.engine.setAway(away)
  }

  settingsChanged(next: Settings, prev: Settings): void {
    if (JSON.stringify(next.wallpaper) === JSON.stringify(prev.wallpaper)) return
    if (next.wallpaper.interactive !== prev.wallpaper.interactive) for (const s of this.surfaces.values()) this.send(s, { interactive: next.wallpaper.interactive || s.preview })
    this.applyPause()
    this.sync()
  }

  // ---- windows --------------------------------------------------------------------------------

  /** Bring the wallpaper windows in line with the settings, profiles and displays. */
  sync(): void {
    const want = new Map<string, { display: Display; profile: WallpaperProfile }>()
    if (this.supported && this.d.settings().wallpaper.enabled) {
      const assigned = this.d.service.repo.assignments()
      for (const disp of screen.getAllDisplays()) {
        const key = displayKeyOf(disp.id, disp.bounds)
        const id = assigned.get(key)
        const profile = id ? this.d.service.get(id) : null
        if (profile) want.set(key, { display: disp, profile })
      }
    }
    for (const [key, s] of this.surfaces) {
      if (s.preview) continue
      const w = want.get(key)
      if (!w || w.profile.id !== s.profileId || !sameRect(s.origin, w.display.bounds)) this.closeSurface(s)
    }
    for (const key of [...this.displayState.keys()]) if (!want.has(key)) this.displayState.delete(key)
    for (const [key, { display, profile }] of want) {
      const s = this.surfaces.get(key)
      if (s) this.refreshSurface(s, profile)
      else this.openSurface(key, profile, display.bounds, floorOf(display), false)
    }
    const preview = this.surfaces.get(PREVIEW_KEY)
    if (preview) {
      const p = this.d.service.get(preview.profileId)
      if (p) this.refreshSurface(preview, p)
      else this.closeSurface(preview)
    }
    this.syncEngine()
    this.updatePointerWatch()
    this.d.onStatus()
  }

  /** Show a wallpaper in an ordinary window, to try it out (works on every system). */
  openPreview(profileId: string): void {
    const profile = this.d.service.get(profileId)
    if (!profile) throw new Error('That wallpaper no longer exists.')
    const existing = this.surfaces.get(PREVIEW_KEY)
    if (existing && existing.profileId !== profileId) this.closeSurface(existing)
    const again = this.surfaces.get(PREVIEW_KEY)
    if (again) {
      again.win.show()
      again.win.focus()
      return
    }
    const area = screen.getPrimaryDisplay().workArea
    const origin = {
      x: Math.round(area.x + (area.width - PREVIEW_SIZE.width) / 2),
      y: Math.round(area.y + (area.height - PREVIEW_SIZE.height) / 2),
      ...PREVIEW_SIZE,
    }
    this.openSurface(PREVIEW_KEY, profile, origin, PREVIEW_SIZE.height, true)
    this.syncEngine()
    this.d.onStatus()
  }

  closePreview(): void {
    const s = this.surfaces.get(PREVIEW_KEY)
    if (s) this.closeSurface(s)
    this.syncEngine()
    this.d.onStatus()
  }

  private openSurface(key: string, profile: WallpaperProfile, origin: Rect, floor: number, preview: boolean): void {
    const win = new BrowserWindow({
      ...(preview
        ? { width: origin.width, height: origin.height, useContentSize: true, x: origin.x, y: origin.y, title: 'Wallpaper preview (not your real wallpaper)', icon: this.d.icon }
        : {
            ...origin,
            frame: false,
            focusable: false,
            skipTaskbar: true,
            resizable: false,
            movable: false,
            hasShadow: false,
            enableLargerThanScreen: true,
            title: 'MyPet live wallpaper',
            ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
          }),
      show: false,
      minimizable: preview,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: '#1d2433',
      autoHideMenuBar: true,
      webPreferences: {
        preload: this.d.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        backgroundThrottling: false,
        devTools: !app.isPackaged,
      },
    })
    if (preview) win.setMenu(null)
    win.on('page-title-updated', (e) => e.preventDefault())
    const s: WallpaperSurface = { key, win, profileId: profile.id, preview, origin, floor, scene: this.sceneFor(profile, origin, floor), pets: new Map(), ready: false, closing: false, pointerSent: false }
    s.pets = this.petsFor(profile, s)
    this.surfaces.set(key, s)
    if (preview) {
      // The preview's own content area is its "display".
      const place = (): void => {
        if (win.isDestroyed()) return
        const b = win.getContentBounds()
        s.origin = b
        s.floor = b.height
        const p = this.d.service.get(s.profileId)
        if (p) this.refreshSurface(s, p)
      }
      win.on('resize', place)
      win.on('move', () => {
        if (!win.isDestroyed()) s.origin = win.getContentBounds()
      })
    }
    win.on('closed', () => {
      if (this.surfaces.get(key) !== s) return
      this.surfaces.delete(key)
      this.syncEngine()
      this.updatePointerWatch()
      if (!s.closing && !preview) {
        // Windows or Explorer took it away (e.g. the desktop was rebuilt): put it back.
        this.d.log.warn('Live wallpaper window closed unexpectedly', { display: key })
        this.scheduleResync(true)
      }
      this.d.onStatus()
    })
    win.webContents.on('render-process-gone', (_e, details) => {
      this.d.log.error('Wallpaper renderer gone', details)
      if (!win.isDestroyed()) win.destroy()
    })
    loadPage(win, 'wallpaper').catch((err) => this.d.log.error('Failed to load wallpaper page', err))
  }

  private closeSurface(s: WallpaperSurface): void {
    s.closing = true
    if (this.surfaces.get(s.key) === s) this.surfaces.delete(s.key)
    if (!s.win.isDestroyed()) s.win.destroy()
    if (!s.preview && this.supported) {
      // Let Windows draw its own wallpaper again where ours was.
      void this.d.helper.request('refresh-wallpaper')
    }
  }

  private refreshSurface(s: WallpaperSurface, profile: WallpaperProfile): void {
    s.profileId = profile.id
    const scene = this.sceneFor(profile, s.origin, s.floor)
    s.scene = scene
    const old = s.pets
    s.pets = this.petsFor(profile, s)
    // Pets already there keep their place.
    for (const [id, p] of s.pets) {
      const o = old.get(id)
      if (o) p.rect = { ...p.rect, x: Math.min(o.rect.x, Math.max(0, s.origin.width - p.rect.width)) }
    }
    this.send(s, { scene, pets: [...s.pets.values()] })
  }

  private sceneFor(profile: WallpaperProfile, origin: Rect, floor: number): WallpaperScene {
    const env = ENVIRONMENTS.find((e) => e.id === profile.environment)
    const ground = profile.kind === 'environment' && env ? Math.min(Math.round(origin.height * env.ground), floor - 4) : floor - 4
    return { kind: profile.kind, environment: profile.environment, url: profile.fileUrl, color: profile.color, fit: profile.fit, groundY: Math.max(40, ground) }
  }

  private petsFor(profile: WallpaperProfile, s: Pick<WallpaperSurface, 'origin' | 'scene'>): Map<string, WallpaperPetState> {
    const out = new Map<string, WallpaperPetState>()
    const ids = profile.petIds.filter((id) => this.d.pet(id))
    ids.forEach((id, i) => {
      const p = this.d.pet(id)
      if (!p) return
      const size = windowSizeForPet(stageSize(p.visual.model.box, profile.petScale))
      const centre = s.origin.width * (ids.length === 1 ? 0.7 : 0.15 + (0.7 * i) / Math.max(1, ids.length - 1))
      const x = Math.round(Math.min(Math.max(0, centre - size.width / 2), Math.max(0, s.origin.width - size.width)))
      const y = Math.round(this.groundOf(profile, s) - size.height + PET_MARGIN)
      out.set(id, { id, name: p.visual.pet.name, model: p.visual.model, scale: profile.petScale, rect: { x, y, ...size } })
    })
    return out
  }

  private groundOf(profile: WallpaperProfile, s: Pick<WallpaperSurface, 'origin' | 'scene'>): number {
    return s.scene?.groundY ?? this.sceneFor(profile, s.origin, s.origin.height).groundY
  }

  /** The page has loaded: put it in the wallpaper layer (or show the preview). */
  private async onReady(s: WallpaperSurface): Promise<void> {
    s.ready = true
    if (s.preview) {
      s.win.show()
      return
    }
    const rect = process.platform === 'win32' ? screen.dipToScreenRect(null, s.origin) : s.origin
    const hwnd = hwndOf(s.win.getNativeWindowHandle())
    const r = await this.d.helper.request('wallpaper-attach', hwnd, rect.x, rect.y, rect.width, rect.height)
    if (s.win.isDestroyed()) return
    if (r.ok) {
      this.displayState.set(s.key, { state: 'live', error: null, layout: typeof r.layout === 'string' ? r.layout : null })
      this.d.log.info('Live wallpaper placed', { display: s.key, layout: r.layout, parent: r.parent })
      this.recordOriginal()
    } else {
      // Never fall back to a window over the desktop pretending to be the wallpaper.
      this.displayState.set(s.key, { state: 'failed', error: r.error, layout: null })
      this.d.log.warn('Live wallpaper could not be placed', { display: s.key, error: r.error })
      this.closeSurface(s)
    }
    this.updatePointerWatch()
    this.d.onStatus()
  }

  /** Save the Windows wallpaper settings the first time a live wallpaper goes on. */
  private recordOriginal(): void {
    if (this.d.service.original()) return
    void this.d.helper.request('get-wallpaper').then((r) => {
      if (r.ok && typeof r.path === 'string') {
        this.d.service.saveOriginal({ path: r.path, style: String(r.style ?? ''), tile: String(r.tile ?? '') })
        this.d.onStatus()
      }
    })
  }

  private scheduleResync(recovery: boolean): void {
    if (this.resyncTimer) clearTimeout(this.resyncTimer)
    this.resyncTimer = setTimeout(() => {
      this.resyncTimer = null
      if (recovery) {
        const now = Date.now()
        this.recoveries = this.recoveries.filter((t) => now - t < 60_000)
        if (this.recoveries.length >= MAX_RECOVERIES_PER_MINUTE) {
          this.d.log.warn('Live wallpaper keeps being removed; leaving it off for now')
          for (const [key] of this.displayState) this.displayState.set(key, { state: 'failed', error: 'Windows kept removing the live wallpaper. Turn it off and on to try again.', layout: null })
          this.d.onStatus()
          return
        }
        this.recoveries.push(now)
      }
      for (const s of [...this.surfaces.values()]) if (!s.preview) this.closeSurface(s)
      this.sync()
    }, RESYNC_DEBOUNCE_MS)
  }

  private onHelperEvent(e: HelperEvent): void {
    if (e.event === 'explorer-restarted') {
      this.d.log.info('Explorer restarted; placing the live wallpaper again')
      this.scheduleResync(true)
    } else if (e.event === 'pointer') {
      this.onPointer(e.desktop === true && typeof e.x === 'number' && typeof e.y === 'number' ? { x: e.x, y: e.y, down: e.down === true } : null)
    }
  }

  // ---- the mouse over the desktop -------------------------------------------------------------

  private updatePointerWatch(): void {
    const want = this.supported && this.d.settings().wallpaper.interactive && [...this.surfaces.values()].some((s) => !s.preview && s.pets.size > 0)
    if (want === this.pointerWatching) return
    this.pointerWatching = want
    void this.d.helper.request('pointer-watch', want ? 'on' : 'off')
  }

  private onPointer(p: { x: number; y: number; down: boolean } | null): void {
    const dip: Point | null = p ? (process.platform === 'win32' ? screen.screenToDipPoint(p) : p) : null
    for (const s of this.surfaces.values()) {
      if (s.preview) continue
      const o = s.origin
      const inside = dip && dip.x >= o.x && dip.x < o.x + o.width && dip.y >= o.y && dip.y < o.y + o.height
      if (inside && p) {
        s.pointerSent = true
        this.send(s, { pointer: { x: dip.x - o.x, y: dip.y - o.y, down: p.down } })
      } else if (s.pointerSent) {
        s.pointerSent = false
        this.send(s, { pointer: null })
      }
    }
  }

  // ---- pets -----------------------------------------------------------------------------------

  private syncEngine(): void {
    const pets: EnginePet[] = []
    for (const s of this.surfaces.values()) {
      for (const id of s.pets.keys()) {
        const p = this.d.pet(id)
        if (p) pets.push({ id: `${s.key}|${id}`, ...p.engine })
      }
    }
    this.engine.sync(pets)
  }

  private toPet(engineId: string, fn: (s: WallpaperSurface, petId: string) => void): boolean {
    const i = engineId.lastIndexOf('|')
    const s = this.surfaces.get(engineId.slice(0, i))
    const petId = engineId.slice(i + 1)
    if (!s || !s.ready || s.win.isDestroyed() || !s.pets.has(petId)) return false
    fn(s, petId)
    return true
  }

  private frame(engineId: string): PetFrame | null {
    const i = engineId.lastIndexOf('|')
    const s = this.surfaces.get(engineId.slice(0, i))
    const p = s?.pets.get(engineId.slice(i + 1))
    if (!s || !p || !s.ready) return null
    const o = s.origin
    return { bounds: { ...p.rect, x: o.x + p.rect.x, y: o.y + p.rect.y }, area: { x: o.x, y: o.y, width: o.width, height: o.height }, displayKey: s.key }
  }

  // ---- the page -------------------------------------------------------------------------------

  private send(s: WallpaperSurface, update: WallpaperUpdate): void {
    if (s.ready && !s.win.isDestroyed()) s.win.webContents.send(IPC_WALLPAPER.pageUpdate, update)
  }

  findByWebContents(wc: WebContents): WallpaperSurface | undefined {
    for (const s of this.surfaces.values()) if (!s.win.isDestroyed() && s.win.webContents === wc) return s
    return undefined
  }

  initFor(s: WallpaperSurface): WallpaperInit {
    return {
      scene: s.scene,
      pets: [...s.pets.values()],
      preview: s.preview,
      paused: this.paused,
      interactive: s.preview || this.d.settings().wallpaper.interactive,
      perf: this.d.perf(),
    }
  }

  /** The performance preset changed (or the computer went on or off battery). */
  applyPerformance(): void {
    const perf = this.d.perf()
    for (const s of this.surfaces.values()) this.send(s, { perf })
  }

  handleReady(s: WallpaperSurface): void {
    void this.onReady(s)
  }

  handleHover(s: WallpaperSurface, petId: string, over: boolean): void {
    if (s.pets.has(petId)) this.engine.hover(`${s.key}|${petId}`, over)
  }

  handlePetted(s: WallpaperSurface, petId: string): void {
    if (s.pets.has(petId)) this.engine.petted(`${s.key}|${petId}`)
  }

  handlePoke(s: WallpaperSurface, petId: string): void {
    if (s.pets.has(petId)) this.engine.poke(`${s.key}|${petId}`)
  }

  /** Wallpaper pets as the behaviour engine sees them (for tests and the Home page). */
  activity(): { surface: string; petId: string; behavior: string; walking: boolean }[] {
    return this.engine.snapshot().map((a) => {
      const i = a.petId.lastIndexOf('|')
      return { surface: a.petId.slice(0, i), petId: a.petId.slice(i + 1), behavior: a.behavior, walking: a.walking }
    })
  }

  dispose(): void {
    if (this.resyncTimer) clearTimeout(this.resyncTimer)
    this.offHelper?.()
    this.engine.dispose()
    for (const s of [...this.surfaces.values()]) {
      s.closing = true
      if (!s.win.isDestroyed()) s.win.destroy()
    }
    this.surfaces.clear()
    if (this.pointerWatching) void this.d.helper.request('pointer-watch', 'off')
  }
}

function floorOf(d: Display): number {
  return d.workArea.y + d.workArea.height - d.bounds.y
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

function safeBattery(): boolean {
  try {
    return powerMonitor.isOnBatteryPower()
  } catch {
    return false
  }
}
