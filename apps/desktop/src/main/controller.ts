import { app, BrowserWindow, dialog, globalShortcut, nativeTheme, Notification, powerMonitor, screen, shell, type Tray } from 'electron'
import type Database from 'better-sqlite3'
import { PlacementRepository } from '@mypet/database'
import { displayKeyOf, stepScale } from '@mypet/desktop-overlay'
import {
  APP_CONFIG,
  BEHAVIOR_LABELS,
  IPC,
  IPC_PETS,
  IPC_WALLPAPER,
  MAX_WALLPAPER_PETS,
  MAX_PETS_ON_DESKTOP,
  PET_SCALE_DEFAULT,
  movementOf,
  type AppInfo,
  type AppPage,
  type Behavior,
  type FilePickKind,
  type NavTarget,
  type PetDetail,
  type Settings,
  type WallpaperStatus,
} from '@mypet/shared-types'
import { BehaviorEngine, type EnginePet } from './behavior/behavior-engine'
import { DesktopHelper, hwndOf } from './native/desktop-helper'
import { registerWallpaperIpc, type WallpaperHandlers } from './wallpaper-ipc'
import type { WallpaperService } from './services/wallpaper-service'
import { WallpaperManager } from './windows/wallpaper-window'
import { registerIpc, type AppHandlers } from './ipc'
import { buildTrayMenu, createTray, popupPetMenu, type MenuActions } from './menus'
import type { Logger } from './logger'
import type { DataPaths } from './paths'
import type { PetService, PetVisual } from './services/pet-service'
import type { AnimationService } from './services/animation-service'
import type { ProcessingService } from './services/processing-service'
import type { SettingsService } from './services/settings-service'
import { MainWindowController } from './windows/main-window'
import { PetWindowManager } from './windows/pet-window'

export interface ControllerDeps {
  db: Database.Database
  paths: DataPaths
  log: Logger
  settings: SettingsService
  pets: PetService
  processing: ProcessingService
  animations: AnimationService
  wallpapers: WallpaperService
  preload: { app: string; pet: string; wallpaper: string }
  icons: { window: string; tray: string }
  /** Speeds up pets' decisions (development and automated tests only). */
  timeScale?: number
  /** The Windows desktop helper executable (may not exist). */
  helperExe: string
}

const AWAY_POLL_MS = 15_000

const supportsTransparentClickThrough = process.platform === 'win32' || process.platform === 'darwin'

const PICKERS: Record<FilePickKind, { title: string; filters: Electron.FileFilter[]; multi: boolean }> = {
  photos: { title: 'Choose photos of your pet', filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'] }], multi: true },
  videos: { title: 'Choose videos of your pet', filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv'] }], multi: true },
  media: {
    title: 'Choose photos or videos of your pet',
    filters: [{ name: 'Photos and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv'] }],
    multi: true,
  },
  animation: { title: 'Choose an animation', filters: [{ name: 'Animations', extensions: ['webp', 'gif', 'png', 'webm'] }], multi: false },
  frames: { title: 'Choose the frame images, in order', filters: [{ name: 'Images', extensions: ['png', 'webp', 'jpg', 'jpeg'] }], multi: true },
  spritesheet: { title: 'Choose a sprite sheet', filters: [{ name: 'Sprite sheets', extensions: ['png', 'webp'] }], multi: false },
  sound: { title: 'Choose a sound', filters: [{ name: 'Sounds', extensions: ['mp3', 'wav', 'ogg', 'm4a'] }], multi: false },
  wallpaper: { title: 'Choose a picture or video', filters: [{ name: 'Pictures and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'webm', 'm4v'] }], multi: false },
  package: { title: 'Choose a pet package', filters: [{ name: 'MyPet package', extensions: ['mypet'] }], multi: false },
  backup: { title: 'Choose a backup', filters: [{ name: 'MyPet backup', extensions: ['mypetbackup'] }], multi: false },
}

/** Wires the windows, tray, shortcut and IPC together and applies settings as they change. */
export class AppController {
  private quitting = false
  private tray: Tray | null = null
  private shortcutRegistered = false
  private readonly placements: PlacementRepository
  readonly mainWindow: MainWindowController
  readonly petWindows: PetWindowManager
  readonly behavior: BehaviorEngine
  private awayTimer: NodeJS.Timeout | null = null
  private locked = false
  private suspended = false
  /** Paused from the tray: pets hold still and stop drawing until resumed. */
  private userPaused = false
  /** A full-screen app or game is in front (Windows, with the helper). */
  private fullscreen = false
  private fullscreenTimer: NodeJS.Timeout | null = null
  readonly helper: DesktopHelper
  readonly wallpapers: WallpaperManager

  constructor(private readonly d: ControllerDeps) {
    this.placements = new PlacementRepository(d.db)
    this.mainWindow = new MainWindowController({
      preload: d.preload.app,
      icon: d.icons.window,
      log: d.log,
      isQuitting: () => this.quitting,
      onClosedToTray: () => this.noticeStillRunning(),
    })
    this.petWindows = new PetWindowManager({
      preload: d.preload.pet,
      placements: this.placements,
      settings: () => d.settings.get(),
      hitTestMode: supportsTransparentClickThrough ? 'alpha' : 'window',
      log: d.log,
      onPlacementChanged: (p) => this.mainWindow.send(IPC.placementChanged, p),
      onContextMenu: (petId, win) => popupPetMenu(this.menuActions, petId, win),
      onShown: (_petId, win) => this.placeOnLayer(win),
      events: {
        hover: (id, over) => this.behavior.hover(id, over),
        held: (id, on) => this.behavior.held(id, on),
        petted: (id) => this.behavior.petted(id),
        poke: (id) => this.behavior.poke(id),
      },
    })
    this.helper = new DesktopHelper(d.helperExe, d.log)
    const w = this.petWindows
    this.behavior = new BehaviorEngine(
      {
        play: (id, play) => w.play(id, play),
        effect: (id, effect) => w.effect(id, effect),
        setMoving: (id, moving) => w.setMoving(id, moving),
        frame: (id) => w.frame(id),
        moveX: (id, x) => w.moveX(id, x),
        saveSpot: (id) => w.saveSpot(id),
        cursor: () => screen.getCursorScreenPoint(),
      },
      { timeScale: d.timeScale ?? 1 },
    )
    this.wallpapers = new WallpaperManager({
      preload: d.preload.wallpaper,
      helper: this.helper,
      log: d.log,
      service: d.wallpapers,
      settings: () => d.settings.get(),
      pet: (petId) => {
        const v = d.pets.visual(petId)
        return v ? { visual: v, engine: { profile: d.pets.profileOf(v.pet), settings: d.pets.behaviorSettings(v.pet), model: v.model } } : null
      },
      timeScale: d.timeScale ?? 1,
      icon: d.icons.window,
      onStatus: () => this.wallpaperStatusChanged(),
    })
  }

  get launchAtLoginSupported(): boolean {
    return app.isPackaged && (process.platform === 'win32' || process.platform === 'darwin')
  }

  start({ hidden }: { hidden: boolean }): void {
    const { settings, log } = this.d
    nativeTheme.themeSource = settings.get().appearance.theme

    try {
      this.tray = createTray(this.d.icons.tray, () => this.openApp())
    } catch (err) {
      log.warn('System tray unavailable', err)
    }
    this.shortcutRegistered = globalShortcut.register(APP_CONFIG.recoveryShortcut, () => this.recover())
    if (!this.shortcutRegistered) log.warn('Recovery shortcut is in use by another app', { shortcut: APP_CONFIG.recoveryShortcut })

    registerIpc(this.handlers, this.petWindows)
    registerWallpaperIpc(this.wallpaperHandlers, this.wallpapers)
    settings.onChange((next, prev) => this.onSettingsChanged(next, prev))
    this.behavior.setActivity(settings.get().activity)
    this.wallpapers.setActivity(settings.get().activity)
    this.watchPower()
    this.watchFullscreen()

    this.applyLoginItem()
    this.syncPetWindows()
    this.wallpapers.start()
    this.refreshTray()
    if (!hidden) this.mainWindow.show()
  }

  beginQuit(): void {
    this.quitting = true
  }

  shutdown(): void {
    if (this.awayTimer) clearInterval(this.awayTimer)
    this.awayTimer = null
    if (this.fullscreenTimer) clearInterval(this.fullscreenTimer)
    this.fullscreenTimer = null
    this.wallpapers.dispose()
    this.helper.stop()
    this.behavior.dispose()
    globalShortcut.unregisterAll()
    this.petWindows.closeAll()
    this.tray?.destroy()
    this.tray = null
  }

  openApp(to?: AppPage | NavTarget): void {
    this.mainWindow.show(to)
  }

  /**
   * Pets pause while the screen is locked or the computer sleeps, and nap (if they can) while
   * you're away. Only the time since the last keyboard or mouse use is read, never what you do.
   */
  private watchPower(): void {
    const apply = (): void => {
      this.applyPause()
    }
    powerMonitor.on('lock-screen', () => ((this.locked = true), apply()))
    powerMonitor.on('unlock-screen', () => ((this.locked = false), apply()))
    powerMonitor.on('suspend', () => ((this.suspended = true), apply()))
    powerMonitor.on('resume', () => ((this.suspended = false), apply()))
    const poll = (): void => {
      const { awayMinutes } = this.d.settings.get().activity
      try {
        const away = powerMonitor.getSystemIdleTime() >= awayMinutes * 60
        this.behavior.setAway(away)
        this.wallpapers.setAway(away)
      } catch (err) {
        this.d.log.warn('Could not read idle time', err)
      }
    }
    this.awayTimer = setInterval(poll, AWAY_POLL_MS)
  }

  /** Recovery shortcut: make pets visible, clickable and on-screen, and open the app. */
  recover(): void {
    this.d.log.info('Recovery shortcut used')
    this.d.settings.update({ display: { petVisible: true, interaction: 'interactive' } })
    this.bringPetsBack()
    this.openApp()
  }

  /** Desktop Only mode: keep a pet window just above the desktop, behind other windows. */
  private placeOnLayer(win: BrowserWindow): void {
    if (win.isDestroyed() || !this.helper.available) return
    const hwnd = hwndOf(win.getNativeWindowHandle())
    const on = this.d.settings.get().display.desktopOnly
    void this.helper.request(on ? 'desktop-only-add' : 'desktop-only-remove', hwnd).then((r) => {
      if (!r.ok) this.d.log.warn('Desktop Only mode could not place a pet', { error: r.error })
    })
  }

  /** Pets hold still while a full-screen app or game is in front (checked every few seconds). */
  private watchFullscreen(): void {
    if (!this.helper.available) return
    this.fullscreenTimer = setInterval(() => {
      const s = this.d.settings.get()
      if (!s.activity.pauseInFullscreen || (!this.petWindows.activePetIds.length && !s.wallpaper.enabled)) {
        if (this.fullscreen) ((this.fullscreen = false), this.applyPause())
        return
      }
      void this.helper.request('fullscreen').then((r) => {
        const fs = r.ok && r.fullscreen === true
        if (fs !== this.fullscreen) {
          this.fullscreen = fs
          this.applyPause()
        }
      })
    }, 3000)
  }

  private applyPause(): void {
    const paused = this.locked || this.suspended || this.userPaused || this.fullscreen
    this.behavior.setPaused(paused)
    this.petWindows.setPaused(paused)
    this.wallpapers.setPaused(paused)
  }

  private bringPetsBack(): void {
    this.behavior.stopWalking()
    for (const v of this.d.pets.activeVisuals()) this.petWindows.resetPosition(v.pet.id)
  }

  // ---- state sync ----------------------------------------------------------------------

  private syncPetWindows(): void {
    if (!this.d.settings.get().display.petVisible) {
      this.petWindows.closeAll()
      this.behavior.sync([])
      return
    }
    const visuals = this.d.pets.activeVisuals()
    this.petWindows.sync(visuals)
    this.behavior.sync(visuals.map((v) => this.enginePet(v)))
  }

  private enginePet(v: PetVisual): EnginePet {
    return { id: v.pet.id, profile: this.d.pets.profileOf(v.pet), settings: this.d.pets.behaviorSettings(v.pet), model: v.model }
  }

  /** Something about a pet changed (new photo finished, profile edited...). */
  petChanged(petId: string): void {
    this.mainWindow.send(IPC_PETS.petChanged, petId)
    this.mainWindow.send(IPC.petsChanged)
    const pet = this.d.pets.get(petId)
    if (pet?.isActive) this.syncPetWindows()
    this.wallpapers.sync()
    this.refreshTray()
  }

  private onSettingsChanged(next: Settings, prev: Settings): void {
    if (next.appearance.theme !== prev.appearance.theme) nativeTheme.themeSource = next.appearance.theme
    if (JSON.stringify(next.display) !== JSON.stringify(prev.display)) {
      this.petWindows.applySettings(next)
      this.syncPetWindows()
      if (next.display.desktopOnly !== prev.display.desktopOnly) for (const { win } of this.petWindows.shownWindows()) this.placeOnLayer(win)
    }
    if (JSON.stringify(next.startup) !== JSON.stringify(prev.startup)) this.applyLoginItem()
    if (JSON.stringify(next.activity) !== JSON.stringify(prev.activity)) {
      this.behavior.setActivity(next.activity)
      this.wallpapers.setActivity(next.activity)
    }
    this.wallpapers.settingsChanged(next, prev)
    this.mainWindow.send(IPC.settingsChanged, next)
    this.refreshTray()
  }

  private applyLoginItem(): void {
    if (!this.launchAtLoginSupported) return
    const { launchAtLogin, startHidden } = this.d.settings.get().startup
    app.setLoginItemSettings({ openAtLogin: launchAtLogin, args: startHidden ? ['--hidden'] : [] })
  }

  private refreshTray(): void {
    if (!this.tray || this.tray.isDestroyed()) return
    this.tray.setContextMenu(buildTrayMenu(this.menuActions, this.shortcutRegistered ? APP_CONFIG.recoveryShortcutLabel : null))
  }

  private noticeStillRunning(): void {
    const { settings } = this.d
    if (settings.get().notices.trayHintShown) return
    settings.update({ notices: { trayHintShown: true } })
    if (!Notification.isSupported()) return
    new Notification({
      title: `${APP_CONFIG.appName} is still running`,
      body: 'Your pet stays on your desktop. Open the app again from its icon near the clock.',
      silent: true,
    }).show()
  }

  private setPetActive(petId: string, active: boolean): void {
    if (active) {
      const others = this.d.pets.pets.listActive().filter((p) => p.id !== petId)
      if (others.length >= MAX_PETS_ON_DESKTOP) {
        throw new Error(`Up to ${MAX_PETS_ON_DESKTOP} pets can be on your desktop at once. Take one off first.`)
      }
    }
    this.d.pets.setActive(petId, active)
    if (active && !this.d.settings.get().display.petVisible) this.d.settings.update({ display: { petVisible: true } })
    this.syncPetWindows()
    this.mainWindow.send(IPC.petsChanged)
    this.mainWindow.send(IPC_PETS.petChanged, petId)
    this.refreshTray()
  }

  private setPetHidden(petId: string, hidden: boolean): void {
    this.d.pets.setHidden(petId, hidden)
    this.syncPetWindows()
    this.mainWindow.send(IPC.petsChanged)
    this.mainWindow.send(IPC_PETS.petChanged, petId)
    this.refreshTray()
  }

  private requirePet(petId: string): void {
    this.d.pets.require(petId)
  }

  private detail(petId: string): PetDetail {
    return this.d.pets.detail(petId)
  }

  private async pickFiles(kind: FilePickKind): Promise<string[]> {
    const spec = PICKERS[kind]
    const parent = BrowserWindow.getFocusedWindow() ?? undefined
    const options: Electron.OpenDialogOptions = {
      title: spec.title,
      filters: spec.filters,
      properties: spec.multi ? ['openFile', 'multiSelections'] : ['openFile'],
    }
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    return result.canceled ? [] : result.filePaths
  }

  // ---- handlers ------------------------------------------------------------------------

  private readonly handlers: AppHandlers = {
    isAppWindow: (wc) => this.mainWindow.isWebContents(wc),
    getAppInfo: (): AppInfo => ({
      name: APP_CONFIG.appName,
      version: app.getVersion(),
      platform: process.platform,
      milestone: APP_CONFIG.milestone,
      dataDir: this.d.paths.root,
      recoveryShortcut: APP_CONFIG.recoveryShortcutLabel,
      recoveryShortcutRegistered: this.shortcutRegistered,
      clickThroughSupported: supportsTransparentClickThrough,
      launchAtLoginSupported: this.launchAtLoginSupported,
      desktopHelperAvailable: this.helper.available,
    }),
    getSettings: () => this.d.settings.get(),
    updateSettings: (patch) => this.d.settings.update(patch),
    listPets: () => this.d.pets.list(),
    activatePet: (id) => this.setPetActive(id, true),
    getPlacement: (id) => {
      this.requirePet(id)
      return this.placements.get(id)
    },
    updatePlacement: ({ petId, scale, opacity, displayKey }) => {
      this.requirePet(petId)
      let placement = this.placements.get(petId)
      if (displayKey !== undefined) placement = this.petWindows.setDisplay(petId, displayKey)
      if (scale !== undefined) placement = this.petWindows.setScale(petId, scale)
      if (opacity !== undefined) placement = this.petWindows.setOpacity(petId, opacity)
      return placement
    },
    resetPlacement: (id) => {
      this.requirePet(id)
      return this.petWindows.resetPosition(id)
    },
    listDisplays: () => this.petWindows.displayInfo(),
    openDataFolder: async () => {
      const error = await shell.openPath(this.d.paths.root)
      if (error) throw new Error(error)
    },
    quit: () => this.quit(),

    getPet: (id) => this.detail(id),
    createPet: (profile) => {
      const pet = this.d.pets.create(profile)
      this.mainWindow.send(IPC.petsChanged)
      return this.detail(pet.id)
    },
    updatePetProfile: (id, patch) => {
      this.d.pets.updateProfile(id, patch)
      this.petChanged(id)
      return this.detail(id)
    },
    updatePetBehavior: (id, patch) => {
      this.d.pets.updateBehavior(id, patch)
      this.petChanged(id)
      return this.detail(id)
    },
    deletePet: async (id) => {
      await this.d.processing.cancelForPet(id)
      this.petWindows.close(id)
      await this.d.pets.delete(id)
      this.d.wallpapers.repo.removePet(id)
      this.wallpapers.sync()
      this.syncPetWindows()
      this.mainWindow.send(IPC.petsChanged)
      this.refreshTray()
    },
    duplicatePet: async (id) => {
      const copy = await this.d.pets.duplicate(id)
      this.mainWindow.send(IPC.petsChanged)
      this.refreshTray()
      return this.detail(copy.id)
    },
    setPetActive: (id, on) => this.setPetActive(id, on),
    setPetHidden: (id, on) => this.setPetHidden(id, on),
    setMainPose: (id, poseId) => {
      const pose = this.d.processing.requirePose(poseId)
      if (pose.petId !== id || pose.status !== 'ready') throw new Error('That photo is not ready yet.')
      this.d.pets.pets.update(id, { mainPoseId: poseId })
      this.petChanged(id)
      return this.detail(id)
    },
    setProfilePose: (id, poseId) => {
      const pose = this.d.processing.requirePose(poseId)
      if (pose.petId !== id || pose.status !== 'ready') throw new Error('That photo is not ready yet.')
      this.d.pets.pets.update(id, { profilePoseId: poseId })
      this.petChanged(id)
      return this.detail(id)
    },
    assignBehavior: (id, behavior, assignment) => {
      this.d.pets.assignBehavior(id, behavior, assignment)
      this.petChanged(id)
      return this.detail(id)
    },
    pickFiles: (kind) => this.pickFiles(kind),
    addPhotos: (id, paths) => this.d.processing.addPhotos(id, paths),
    editPose: (id, edit) => this.d.processing.editPose(id, edit),
    saveMask: (id, png) => this.d.processing.saveMask(id, png),
    resetMask: (id) => this.d.processing.resetMask(id),
    cropPose: (id, crop) => this.d.processing.cropPose(id, crop),
    retryPose: (id) => {
      // Runs in the background; progress and failures show up through job updates.
      void this.d.processing.retry(id).catch(() => {})
    },
    replacePose: (id, path) => this.d.processing.replacePose(id, path),
    deletePose: (id) => this.d.processing.deletePose(id),
    updatePose: (id, meta) => {
      const pose = this.d.processing.requirePose(id)
      this.d.pets.poses.update(id, {
        ...(meta.label !== undefined ? { label: meta.label } : {}),
        ...(meta.facing !== undefined ? { facing: meta.facing } : {}),
        ...(meta.scale !== undefined ? { scale: meta.scale } : {}),
      })
      this.petChanged(pose.petId)
    },
    listJobs: () => this.d.processing.jobs(),
    cancelJob: (id) => this.d.processing.cancel(id),
    engineStatus: () => this.d.processing.engineStatus(),

    addVideos: (id, paths) => this.d.animations.addVideos(id, paths),
    deleteMedia: (id) => this.d.animations.deleteMedia(id),
    createVideoAnimation: (id, req) => this.d.animations.createFromVideo(id, req),
    importAnimation: (id, req) => this.d.animations.importFiles(id, req),
    importAnimationFrames: (id, data) => this.d.animations.importFrameData(id, data),
    updateAnimation: (id, patch) => this.petChanged(this.d.animations.update(id, patch)),
    retryAnimation: (id) => {
      // Runs in the background; progress and failures show up through job updates.
      this.d.animations.assertRetryable(id)
      void this.d.animations.retry(id).catch(() => {})
    },
    deleteAnimation: async (id) => {
      await this.d.animations.delete(id)
    },
    previewBehavior: (id, behavior) => this.previewBehavior(id, behavior),
    petActivity: () => this.behavior.snapshot().map(({ petId, behavior, walking }) => ({ petId, behavior, walking })),
  }

  /** Show a behaviour on the desktop for a while (walking moves the pet), then carry on as usual. */
  private previewBehavior(petId: string, behavior: Behavior): void {
    const visual = this.d.pets.visual(petId)
    if (!visual) throw new Error('This pet has nothing to show yet.')
    if (!visual.model.behaviors[behavior]) throw new Error(`Nothing is chosen for "${BEHAVIOR_LABELS[behavior]}" yet.`)
    const asset = visual.model.assets.find((a) => a.key === visual.model.behaviors[behavior])
    const clipMs = asset && asset.kind === 'animation' && asset.fps > 0 ? (asset.urls.length / asset.fps / asset.speed) * 1000 : 0
    const ms = Math.min(20_000, Math.max(6000, clipMs * 2))
    if (!this.behavior.command(petId, behavior, ms)) throw new Error('Put this pet on your desktop first, then try the preview again.')
  }

  private quit(): void {
    this.quitting = true
    app.quit()
  }

  private readonly menuActions: MenuActions = {
    settings: () => this.d.settings.get(),
    desktopPets: () =>
      this.d.pets.pets
        .listActive()
        .filter((p) => !!this.d.pets.visual(p.id))
        .map((p) => ({ id: p.id, name: p.name, hidden: p.isHidden })),
    petInfo: (petId) => {
      const v = this.d.pets.visual(petId)
      if (!v) return null
      const settings = this.d.pets.behaviorSettings(v.pet)
      const walks = movementOf(v.model, { roam: true, glideWhenNoWalk: false }) === 'walks'
      const placement = this.placements.get(petId)
      return {
        name: v.pet.name,
        builtin: v.pet.origin === 'builtin',
        abilities: Object.keys(v.model.behaviors) as Behavior[],
        movement: movementOf(v.model, settings),
        walks,
        canWalk: walks || settings.glideWhenNoWalk,
        settings,
        current: this.behavior.snapshot().find((x) => x.petId === petId)?.behavior ?? null,
        scale: placement.scale,
        opacity: placement.opacity,
        displayKey: this.petWindows.frame(petId)?.displayKey ?? placement.displayKey,
      }
    },
    displays: () => this.petWindows.displayInfo().map((d) => ({ key: d.key, label: d.label })),
    openApp: (to) => this.openApp(to),
    setPetsVisible: (visible) => this.d.settings.update({ display: { petVisible: visible } }),
    setClickThrough: (on) => this.d.settings.update({ display: { interaction: on ? 'click-through' : 'interactive' } }),
    setAlwaysOnTop: (on) => this.d.settings.update({ display: { alwaysOnTop: on } }),
    resizePet: (petId, direction) => {
      const scale = direction === 0 ? PET_SCALE_DEFAULT : stepScale(this.placements.get(petId).scale, direction)
      this.petWindows.setScale(petId, scale)
    },
    setPetOpacity: (petId, opacity) => this.petWindows.setOpacity(petId, opacity),
    moveToDisplay: (petId, key) => this.guardMenu(() => this.petWindows.setDisplay(petId, key)),
    resetPetPosition: (petId) => this.petWindows.resetPosition(petId),
    bringPetsBack: () => this.bringPetsBack(),
    paused: () => this.userPaused,
    setPaused: (on) => {
      this.userPaused = on
      this.applyPause()
      this.refreshTray()
    },
    doBehavior: (petId, behavior) => this.behavior.command(petId, behavior),
    wakePet: (petId) => this.behavior.wake(petId),
    updatePetBehavior: (petId, patch) =>
      this.guardMenu(() => {
        this.d.pets.updateBehavior(petId, patch)
        this.petChanged(petId)
      }),
    setPetHidden: (petId, hidden) => this.guardMenu(() => this.setPetHidden(petId, hidden)),
    removePet: (petId) => this.guardMenu(() => this.setPetActive(petId, false)),
    wallpaperOn: () => (this.wallpapers.supported ? this.d.settings.get().wallpaper.enabled : null),
    setWallpaperOn: (on) => this.guardMenu(() => this.setWallpaperEnabled(on)),
    quit: () => this.quit(),
  }

  // ---- live wallpapers -------------------------------------------------------------------

  private wallpaperStatusChanged(): void {
    if (!this.wallpapers) return
    this.mainWindow.send(IPC_WALLPAPER.statusChanged, this.wallpapers.status())
    this.refreshTray()
  }

  /** Pets that join a new wallpaper: the ones on the desktop, or else the first pet that can be shown. */
  private defaultWallpaperPets(): string[] {
    const active = this.d.pets.activeVisuals().map((v) => v.pet.id)
    if (active.length) return active.slice(0, MAX_WALLPAPER_PETS)
    const first = this.d.pets.pets.list().find((p) => this.d.pets.visual(p.id))
    return first ? [first.id] : []
  }

  private setWallpaperEnabled(on: boolean): WallpaperStatus {
    if (on && !this.wallpapers.supported) {
      throw new Error('Live wallpapers need Windows 10 or 11 and the desktop helper that comes with the installed app. You can still preview them.')
    }
    if (on && this.d.wallpapers.repo.assignments().size === 0) {
      const profile = this.d.wallpapers.ensureDefault(this.defaultWallpaperPets())
      const primary = screen.getPrimaryDisplay()
      this.d.wallpapers.repo.assign(displayKeyOf(primary.id, primary.bounds), profile.id)
    }
    this.d.settings.update({ wallpaper: { enabled: on } })
    this.wallpapers.sync()
    return this.wallpapers.status()
  }

  private requireWindowsHelper(): void {
    if (!this.wallpapers.supported) throw new Error('Changing the Windows wallpaper needs Windows and the desktop helper that comes with the installed app.')
  }

  private readonly wallpaperHandlers: WallpaperHandlers = {
    isAppWindow: (wc) => this.mainWindow.isWebContents(wc),
    status: () => this.wallpapers.status(),
    list: () => this.d.wallpapers.list(),
    create: (input) => {
      const profile = this.d.wallpapers.create(input, this.defaultWallpaperPets())
      this.wallpaperStatusChanged()
      return profile
    },
    importFile: async (path) => {
      const result = await this.d.wallpapers.importFile(path)
      if (!result.duplicate) {
        const pets = this.defaultWallpaperPets()
        if (pets.length) result.profile = this.d.wallpapers.update(result.profile.id, { petIds: pets })
      }
      this.wallpaperStatusChanged()
      return result
    },
    update: (id, patch) => {
      if (patch.petIds) {
        for (const petId of patch.petIds) if (!this.d.pets.visual(petId)) throw new Error('One of those pets has nothing to show yet.')
      }
      const profile = this.d.wallpapers.update(id, patch)
      this.wallpapers.sync()
      return profile
    },
    delete: async (id) => {
      await this.d.wallpapers.delete(id)
      this.wallpapers.sync()
    },
    assign: (displayKey, profileId) => {
      if (profileId) this.d.wallpapers.require(profileId)
      this.d.wallpapers.repo.assign(displayKey, profileId)
      this.wallpapers.sync()
      return this.wallpapers.status()
    },
    setEnabled: (on) => this.setWallpaperEnabled(on),
    preview: (id) => (id ? this.wallpapers.openPreview(id) : this.wallpapers.closePreview()),
    setWindowsWallpaper: async (id) => {
      this.requireWindowsHelper()
      const row = this.d.wallpapers.require(id)
      const file = this.d.wallpapers.filePath(row)
      if (row.kind !== 'image' || !file) throw new Error('Only a picture can be the Windows wallpaper.')
      // Save the current Windows wallpaper first, so it can be put back.
      if (!this.d.wallpapers.original()) {
        const cur = await this.helper.request('get-wallpaper')
        if (!cur.ok || typeof cur.path !== 'string') throw new Error("Couldn't read the current Windows wallpaper, so it wasn't changed.")
        this.d.wallpapers.saveOriginal({ path: cur.path, style: String(cur.style ?? ''), tile: String(cur.tile ?? '') })
      }
      const r = await this.helper.request('set-wallpaper', Buffer.from(file, 'utf8').toString('base64'), '10', '0')
      if (!r.ok || r.applied !== true) throw new Error(`Windows didn't accept the picture${r.ok ? '' : `: ${r.error}`}.`)
      this.d.wallpapers.changedWindowsWallpaper = true
      this.d.log.info('Set a picture as the Windows wallpaper')
      this.wallpaperStatusChanged()
      return this.wallpapers.status()
    },
    restoreOriginal: async () => {
      this.requireWindowsHelper()
      const saved = this.d.wallpapers.original()
      if (!saved) throw new Error('No earlier Windows wallpaper was saved, so there is nothing to restore.')
      if (this.d.settings.get().wallpaper.enabled) this.d.settings.update({ wallpaper: { enabled: false } })
      this.wallpapers.sync()
      const enc = (v: string): string => (v ? v : '-')
      const r = await this.helper.request(
        'set-wallpaper',
        saved.path ? Buffer.from(saved.path, 'utf8').toString('base64') : '-',
        enc(saved.style),
        enc(saved.tile),
      )
      if (!r.ok || r.applied !== true) throw new Error(`Windows didn't restore the wallpaper${r.ok ? '' : `: ${r.error}`}. The live wallpaper is off.`)
      this.d.wallpapers.forgetOriginal()
      this.d.log.info('Restored the original Windows wallpaper')
      this.wallpaperStatusChanged()
      return this.wallpapers.status()
    },
    activity: () => this.wallpapers.activity(),
  }

  /** Menu clicks have nowhere to show an error, so log it instead of crashing. */
  private guardMenu(fn: () => unknown): void {
    try {
      fn()
    } catch (err) {
      this.d.log.warn('Menu action failed', err)
    }
  }
}
