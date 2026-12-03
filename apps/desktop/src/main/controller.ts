import { app, globalShortcut, nativeTheme, Notification, shell, type Tray } from 'electron'
import type Database from 'better-sqlite3'
import { PlacementRepository } from '@mypet/database'
import { stepScale } from '@mypet/desktop-overlay'
import { APP_CONFIG, IPC, PET_SCALE_DEFAULT, type AppInfo, type AppPage, type Settings } from '@mypet/shared-types'
import { registerIpc, type AppHandlers } from './ipc'
import { buildTrayMenu, createTray, popupPetMenu, type MenuActions } from './menus'
import type { Logger } from './logger'
import type { DataPaths } from './paths'
import type { PetService } from './services/pet-service'
import type { SettingsService } from './services/settings-service'
import { MainWindowController } from './windows/main-window'
import { PetWindowManager } from './windows/pet-window'

export interface ControllerDeps {
  db: Database.Database
  paths: DataPaths
  log: Logger
  settings: SettingsService
  pets: PetService
  preload: { app: string; pet: string }
  icons: { window: string; tray: string }
}

const supportsTransparentClickThrough = process.platform === 'win32' || process.platform === 'darwin'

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
    this.syncPetWindow()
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

  /** Recovery shortcut: make the pet visible, clickable and on-screen, and open the app. */
  recover(): void {
    this.d.log.info('Recovery shortcut used')
    this.d.settings.update({ display: { petVisible: true, interaction: 'interactive' } })
    const active = this.d.pets.activeVisual()
    if (active) this.petWindows.resetPosition(active.pet.id)
    this.openApp()
  }

  // ---- state sync ----------------------------------------------------------------------

  private syncPetWindow(): void {
    const visual = this.d.pets.activeVisual()
    if (!visual || !this.d.settings.get().display.petVisible) this.petWindows.closeAll()
    else this.petWindows.show(visual)
  }

  private onSettingsChanged(next: Settings, prev: Settings): void {
    if (next.appearance.theme !== prev.appearance.theme) nativeTheme.themeSource = next.appearance.theme
    if (JSON.stringify(next.display) !== JSON.stringify(prev.display)) {
      this.petWindows.applySettings(next)
      this.syncPetWindow()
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
    this.tray.setContextMenu(
      buildTrayMenu(this.menuActions, this.shortcutRegistered ? APP_CONFIG.recoveryShortcutLabel : null),
    )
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

  private activatePet(petId: string): void {
    this.d.pets.activate(petId)
    if (!this.d.settings.get().display.petVisible) this.d.settings.update({ display: { petVisible: true } })
    this.syncPetWindow()
    this.mainWindow.send(IPC.petsChanged)
    this.refreshTray()
  }

  private requirePet(petId: string): void {
    if (!this.d.pets.get(petId)) throw new Error('That pet no longer exists.')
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
    activatePet: (id) => this.activatePet(id),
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
