import { app, BrowserWindow, dialog, globalShortcut, nativeTheme, Notification, shell, type Tray } from 'electron'
import type Database from 'better-sqlite3'
import { PlacementRepository } from '@mypet/database'
import { stepScale } from '@mypet/desktop-overlay'
import {
  APP_CONFIG,
  BEHAVIOR_LABELS,
  IPC,
  IPC_PETS,
  PET_SCALE_DEFAULT,
  type AppInfo,
  type AppPage,
  type Behavior,
  type FilePickKind,
  type PetDetail,
  type Settings,
} from '@mypet/shared-types'
import { registerIpc, type AppHandlers } from './ipc'
import { buildTrayMenu, createTray, popupPetMenu, type MenuActions } from './menus'
import type { Logger } from './logger'
import type { DataPaths } from './paths'
import type { PetService } from './services/pet-service'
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
  preload: { app: string; pet: string }
  icons: { window: string; tray: string }
}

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
  wallpaper: { title: 'Choose a wallpaper', filters: [{ name: 'Images and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'webm'] }], multi: false },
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
      onContextMenu: (petId, win) => {
        const pet = d.pets.get(petId)
        if (pet) popupPetMenu(this.menuActions, petId, pet.name, win)
      },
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
    settings.onChange((next, prev) => this.onSettingsChanged(next, prev))

    this.applyLoginItem()
    this.syncPetWindows()
    this.refreshTray()
    if (!hidden) this.mainWindow.show()
  }

  beginQuit(): void {
    this.quitting = true
  }

  shutdown(): void {
    globalShortcut.unregisterAll()
    this.petWindows.closeAll()
    this.tray?.destroy()
    this.tray = null
  }

  openApp(page?: AppPage): void {
    this.mainWindow.show(page)
  }

  /** Recovery shortcut: make pets visible, clickable and on-screen, and open the app. */
  recover(): void {
    this.d.log.info('Recovery shortcut used')
    this.d.settings.update({ display: { petVisible: true, interaction: 'interactive' } })
    for (const v of this.d.pets.activeVisuals()) this.petWindows.resetPosition(v.pet.id)
    this.openApp()
  }

  // ---- state sync ----------------------------------------------------------------------

  private syncPetWindows(): void {
    if (!this.d.settings.get().display.petVisible) this.petWindows.closeAll()
    else this.petWindows.sync(this.d.pets.activeVisuals())
  }

  /** Something about a pet changed (new photo finished, profile edited...). */
  petChanged(petId: string): void {
    this.mainWindow.send(IPC_PETS.petChanged, petId)
    this.mainWindow.send(IPC.petsChanged)
    const pet = this.d.pets.get(petId)
    if (pet?.isActive) this.syncPetWindows()
    this.refreshTray()
  }

  private onSettingsChanged(next: Settings, prev: Settings): void {
    if (next.appearance.theme !== prev.appearance.theme) nativeTheme.themeSource = next.appearance.theme
    if (JSON.stringify(next.display) !== JSON.stringify(prev.display)) {
      this.petWindows.applySettings(next)
      this.syncPetWindows()
    }
    if (JSON.stringify(next.startup) !== JSON.stringify(prev.startup)) this.applyLoginItem()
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
      this.syncPetWindows()
      this.mainWindow.send(IPC.petsChanged)
      this.refreshTray()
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
  }

  private previewTimers = new Map<string, NodeJS.Timeout>()

  /** Show a behaviour on the desktop for a while, then go back to the usual idle artwork. */
  private previewBehavior(petId: string, behavior: Behavior): void {
    const visual = this.d.pets.visual(petId)
    if (!visual) throw new Error('This pet has nothing to show yet.')
    if (!visual.model.behaviors[behavior]) throw new Error(`Nothing is chosen for "${BEHAVIOR_LABELS[behavior]}" yet.`)
    if (!this.petWindows.play(petId, { behavior })) throw new Error('Put this pet on your desktop first, then try the preview again.')
    const asset = visual.model.assets.find((a) => a.key === visual.model.behaviors[behavior])
    const clipMs = asset && asset.kind === 'animation' && asset.fps > 0 ? (asset.urls.length / asset.fps / asset.speed) * 1000 : 0
    const ms = Math.min(20_000, Math.max(6000, clipMs * 2))
    clearTimeout(this.previewTimers.get(petId))
    this.previewTimers.set(
      petId,
      setTimeout(() => {
        this.previewTimers.delete(petId)
        this.petWindows.play(petId, { behavior: 'idle' })
      }, ms),
    )
  }

  private quit(): void {
    this.quitting = true
    app.quit()
  }

  private readonly menuActions: MenuActions = {
    settings: () => this.d.settings.get(),
    activePet: () => {
      const v = this.d.pets.activeVisual()
      return v ? { id: v.pet.id, name: v.pet.name } : null
    },
    scaleOf: (petId) => this.placements.get(petId).scale,
    openApp: (page) => this.openApp(page),
    setPetVisible: (visible) => this.d.settings.update({ display: { petVisible: visible } }),
    setClickThrough: (on) => this.d.settings.update({ display: { interaction: on ? 'click-through' : 'interactive' } }),
    setAlwaysOnTop: (on) => this.d.settings.update({ display: { alwaysOnTop: on } }),
    resizePet: (petId, direction) => {
      const scale = direction === 0 ? PET_SCALE_DEFAULT : stepScale(this.placements.get(petId).scale, direction)
      this.petWindows.setScale(petId, scale)
    },
    resetPetPosition: (petId) => this.petWindows.resetPosition(petId),
    quit: () => this.quit(),
  }
}
