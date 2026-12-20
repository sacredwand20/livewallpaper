import { app, BrowserWindow, dialog, globalShortcut, nativeTheme, Notification, powerMonitor, screen, shell, type Tray } from 'electron'
import type Database from 'better-sqlite3'
import { PlacementRepository } from '@mypet/database'
import { displayKeyOf, stepScale } from '@mypet/desktop-overlay'
import {
  APP_CONFIG,
  effectivePerformance,
  type PerformanceProfile,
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
import { registerActivitiesIpc } from './activities-ipc'
import { ActivityService } from './services/activity-service'
import { BubbleWindow } from './windows/bubble-window'
import { Playroom } from './windows/toy-window'
import { HistoryService } from './services/history-service'
import { CareService } from './services/care-service'
import { talkLine } from '@mypet/desktop-overlay'
import { SOUND_EVENTS, type CareAction, type PetCare, type SoundEvent } from '@mypet/shared-types'
import { IPC_ACTIVITIES } from '@mypet/shared-types'
import { join } from 'node:path'
import { ChatRepository, MemoryRepository } from '@mypet/database'
import { electronCipher, registerCompanionIpc, testChatOverrides } from './companion-ipc'
import { AnthropicClient, OllamaClient, OpenAIClient } from './services/chat-providers'
import { CompanionService } from './services/companion-service'
import { SecretStore } from './services/secret-store'
import { ComfyClient, GenerationService } from './services/generation-service'
import { registerGenerationIpc } from './generation-ipc'
import { registerBackupIpc } from './backup-ipc'
import { BUILD_COMMIT, registerSupportIpc } from './support-ipc'
import { registerHistoryIpc } from './history-ipc'
import { registerSpeechIpc } from './speech-ipc'
import { SpeechService } from './services/speech-service'
import { setVoiceReady } from './security'
import type { WorkerClient } from './worker/worker-client'
import { IPC_SPEECH } from '@mypet/shared-types'
import { BackupService } from './services/backup-service'
import { IPC_GENERATION } from '@mypet/shared-types'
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
  preload: { app: string; pet: string; wallpaper: string; bubble: string }
  icons: { window: string; tray: string }
  /** Speeds up pets' decisions (development and automated tests only). */
  timeScale?: number
  /** The Windows desktop helper executable (may not exist). */
  helperExe: string
  /** Set when a backup was restored at this start: where the replaced data was kept. */
  restoredKeptAt?: string | null
  /** The processing worker (also used for offline speech to text). */
  worker: WorkerClient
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
  readonly activities: ActivityService
  readonly bubble: BubbleWindow
  readonly playroom: Playroom
  readonly history: HistoryService
  /** When the computer was last noticed idle (for naps in the history). */
  private awaySince: number | null = null
  private historyTimer: NodeJS.Timeout | null = null
  private speech: SpeechService | null = null
  readonly care: CareService
  readonly companion: CompanionService
  readonly comfy: ComfyClient
  readonly generation: GenerationService
  readonly backup: BackupService
  private careTimer: NodeJS.Timeout | null = null
  private onBattery = false
  private activityTimer: NodeJS.Timeout | null = null
  /** Bubbles already shown as a Windows notification (when no pet was on screen). */
  private notified = new Set<string>()
  private spokenBubble: string | null = null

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
      perf: () => this.perfProfile(),
      events: {
        hover: (id, over) => this.behavior.hover(id, over),
        held: (id, on) => this.behavior.held(id, on),
        petted: (id) => {
          this.behavior.petted(id)
          this.history?.record('interaction', { petId: id, detail: 'petted' })
        },
        poke: (id) => {
          this.behavior.poke(id)
          this.history?.record('interaction', { petId: id, detail: 'clicked' })
        },
      },
    })
    this.helper = new DesktopHelper(d.helperExe, d.log)
    const w = this.petWindows
    this.behavior = new BehaviorEngine(
      {
        play: (id, play) => {
          const ok = w.play(id, play)
          if (ok && (SOUND_EVENTS as readonly string[]).includes(play.behavior)) this.playSound(id, play.behavior as SoundEvent)
          return ok
        },
        effect: (id, effect) => w.effect(id, effect),
        setMoving: (id, moving) => w.setMoving(id, moving),
        frame: (id) => w.frame(id),
        moveX: (id, x) => w.moveX(id, x),
        saveSpot: (id) => w.saveSpot(id),
        cursor: () => screen.getCursorScreenPoint(),
        plaything: () => this.playroom?.plaything() ?? null,
        touched: (id) => this.playroom?.touched(id),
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
      perf: () => this.perfProfile(),
      icon: d.icons.window,
      onStatus: () => this.wallpaperStatusChanged(),
    })
    this.history = new HistoryService({ db: d.db, settings: () => d.settings.get().history })
    this.activities = new ActivityService({
      record: (kind, opts) => this.history.record(kind, opts),
      db: d.db,
      reminderSettings: () => d.settings.get().reminders,
      activitySettings: () => d.settings.get().activity,
      speaker: (preferred) => this.speaker(preferred),
      changed: () => this.activitiesChanged(),
    })
    this.care = new CareService({
      db: d.db,
      mode: () => d.settings.get().care.mode,
      ask: (petId, text) => this.activities.say(petId, d.pets.get(petId)?.name ?? 'Your pet', text, { type: 'care', petId }),
    })
    const testChat = testChatOverrides()
    this.companion = new CompanionService({
      settings: () => d.settings.get().companion,
      updateConsent: (provider, at) => d.settings.update({ companion: { consent: { ...d.settings.get().companion.consent, [provider]: at } } }),
      secrets: new SecretStore(join(d.paths.root, 'secrets'), testChat?.cipher ?? electronCipher),
      clients: {
        anthropic: new AnthropicClient(testChat?.anthropicUrl),
        openai: new OpenAIClient(testChat?.openaiUrl),
        ollama: new OllamaClient(() => d.settings.get().companion.ollamaUrl),
      },
      chats: new ChatRepository(d.db),
      memory: new MemoryRepository(d.db),
      pet: (id) => {
        const p = d.pets.get(id)
        if (!p) return null
        const profile = d.pets.profileOf(p)
        return { id, name: p.name, species: profile.species, breed: profile.breed, personality: profile.personality, ageNote: profile.ageNote }
      },
    })
    this.comfy = new ComfyClient(() => d.settings.get().generation.comfyUrl)
    this.generation = new GenerationService({
      dir: join(d.paths.root, 'generation'),
      comfy: this.comfy,
      poseCutout: (petId, poseId) => {
        const pose = d.pets.poses.get(poseId)
        if (!pose || pose.petId !== petId || pose.status !== 'ready') return null
        return join(d.pets.files.poseDir(petId, poseId), 'cutout.png')
      },
      tempDir: (petId) => d.pets.files.tempDir(petId),
      importResult: (petId, result, opts) => d.animations.importGenerated(petId, result, opts),
      changed: (s) => this.mainWindow.send(IPC_GENERATION.changed, s),
    })
    this.backup = new BackupService({
      db: d.db,
      paths: d.paths,
      appVersion: app.getVersion(),
      pets: d.pets,
      files: d.pets.files,
      log: d.log,
      restoredKeptAt: d.restoredKeptAt ?? null,
    })
    this.bubble = new BubbleWindow({
      preload: d.preload.bubble,
      log: d.log,
      petWindow: (petId) => {
        const win = this.petWindows.windowOf(petId)
        return win && !win.isDestroyed() && win.isVisible() ? win : null
      },
      onTop: () => true,
    })
    this.playroom = new Playroom({
      log: d.log,
      frame: (petId) => this.petWindows.frame(petId),
      petsOn: (displayKey) =>
        this.petWindows.activePetIds.flatMap((petId) => {
          const f = this.petWindows.frame(petId)
          return f && f.displayKey === displayKey ? [{ petId, bounds: f.bounds }] : []
        }),
      onTop: () => {
        const s = d.settings.get().display
        return s.alwaysOnTop && !s.desktopOnly
      },
      onShown: (win) => this.placeOnLayer(win),
      changed: () => {
        this.behavior.playChanged()
        this.refreshTray()
      },
      fps: () => this.perfProfile().petFps,
    })
  }

  /** Why toys can't come out right now, or null. */
  private toyBlocked(): string | null {
    if (this.userPaused) return 'Pets are paused'
    if (this.fullscreen) return 'A full-screen app is open'
    if (this.locked || this.suspended) return 'The computer is locked'
    if (this.activities.focus) return 'Focus time is on'
    if (this.activities.quietNow()) return 'Quiet hours'
    return null
  }

  /** Toys are put away whenever pets must hold still or be quiet. */
  private checkToy(): void {
    const why = this.toyBlocked()
    if (why && this.playroom?.kind) this.playroom.stop(why)
  }

  get launchAtLoginSupported(): boolean {
    // The portable build runs from a temporary folder, so it can't register itself to start with Windows.
    if (process.env.PORTABLE_EXECUTABLE_DIR) return false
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
    registerActivitiesIpc(
      this.activities,
      this.bubble,
      { get: (petId) => this.care.get(petId), act: (petId, action) => this.careFor(petId, action) },
      (wc) => this.mainWindow.isWebContents(wc),
    )
    registerGenerationIpc(this.generation, this.comfy, (wc) => this.mainWindow.isWebContents(wc))
    registerBackupIpc(this.backup, this.d.pets, (wc) => this.mainWindow.isWebContents(wc), {
      imported: () => this.mainWindow.send(IPC.petsChanged),
      beforeRestart: () => log.info('Restarting to restore a backup'),
    })
    registerHistoryIpc(this.history, (wc) => this.mainWindow.isWebContents(wc))
    this.speech = new SpeechService({
      dir: join(this.d.paths.root, 'speech'),
      worker: this.d.worker,
      settings: () => this.d.settings.get().speech,
      changed: (status) => this.mainWindow.send(IPC_SPEECH.changed, status),
      log: this.d.log,
    })
    setVoiceReady(() => this.speech?.ready() ?? false)
    registerSpeechIpc(this.speech, (wc) => this.mainWindow.isWebContents(wc))
    this.history.prune()
    this.historyTimer = setInterval(() => this.history.prune(), 6 * 60 * 60_000)
    registerSupportIpc({
      db: this.d.db,
      logsDir: this.d.paths.logs,
      settings: () => this.d.settings.get(),
      perf: () => this.perfProfile(),
      onBattery: () => this.onBattery,
      engineStatus: () => this.d.processing.engineStatus(),
      desktopHelper: () => this.helper.available,
      isAppWindow: (wc) => this.mainWindow.isWebContents(wc),
    })
    void this.backup.cleanStaging().catch((err) => log.warn('Could not tidy the staging folder', err))
    registerCompanionIpc(this.companion, (wc) => this.mainWindow.isWebContents(wc), (petId) => this.behavior.speak(petId))
    settings.onChange((next, prev) => this.onSettingsChanged(next, prev))
    this.behavior.setActivity(settings.get().activity)
    this.wallpapers.setActivity(settings.get().activity)
    this.watchPower()
    this.watchFullscreen()

    this.applyLoginItem()
    this.syncPetWindows()
    this.wallpapers.start()
    this.activities.seedDefaults()
    this.activities.start()
    this.activityTimer = setInterval(() => this.activities.tick(), 5000 / Math.max(1, this.d.timeScale ?? 1))
    this.careTimer = setInterval(() => this.careTick(), 60_000 / Math.max(1, this.d.timeScale ?? 1))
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
    if (this.activityTimer) clearInterval(this.activityTimer)
    this.activityTimer = null
    if (this.careTimer) clearInterval(this.careTimer)
    this.careTimer = null
    this.bubble.dispose()
    this.playroom.dispose()
    this.speech?.dispose()
    if (this.historyTimer) clearInterval(this.historyTimer)
    this.historyTimer = null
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
  /** The performance preset in effect (Low on battery when the battery saver is on). */
  perfProfile(): PerformanceProfile {
    return effectivePerformance(this.d.settings.get().performance, this.onBattery)
  }

  private applyPerformance(): void {
    this.petWindows.applyPerformance()
    this.wallpapers.applyPerformance()
  }

  private watchPower(): void {
    const apply = (): void => {
      this.applyPause()
    }
    try {
      this.onBattery = powerMonitor.isOnBatteryPower()
    } catch {
      this.onBattery = false
    }
    powerMonitor.on('on-battery', () => ((this.onBattery = true), this.applyPerformance()))
    powerMonitor.on('on-ac', () => ((this.onBattery = false), this.applyPerformance()))
    powerMonitor.on('lock-screen', () => ((this.locked = true), apply()))
    powerMonitor.on('unlock-screen', () => ((this.locked = false), apply()))
    powerMonitor.on('suspend', () => ((this.suspended = true), apply()))
    powerMonitor.on('resume', () => ((this.suspended = false), apply()))
    const poll = (): void => {
      const { awayMinutes } = this.d.settings.get().activity
      try {
        const away = powerMonitor.getSystemIdleTime() >= awayMinutes * 60
        this.behavior.setAway(away)
        if (away && this.playroom.kind) this.playroom.stop('you are away')
        this.noteAway(away, awayMinutes)
        this.wallpapers.setAway(away)
        this.activities.setAway(away)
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

  /** Naps while you were away go into the history when you're back (for each pet that slept on the desktop). */
  private noteAway(away: boolean, awayMinutes: number): void {
    if (away && this.awaySince === null) this.awaySince = Date.now() - awayMinutes * 60_000
    if (away || this.awaySince === null) return
    const minutes = (Date.now() - this.awaySince) / 60_000
    this.awaySince = null
    if (minutes < 1 || !this.d.settings.get().activity.sleepWhenAway) return
    for (const petId of this.petWindows.activePetIds) this.history.record('rest', { petId, minutes })
  }

  private applyPause(): void {
    const paused = this.locked || this.suspended || this.userPaused || this.fullscreen
    this.behavior.setPaused(paused)
    this.checkToy()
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
    this.presentBubble()
  }

  // ---- reminders and speech bubbles ------------------------------------------------------------

  /** The pet that says something: the preferred one if it's on screen, else the newest pet on screen. */
  private speaker(preferred: string | null): { petId: string; petName: string } | null {
    if (!this.d.settings.get().display.petVisible) return null
    const shown = this.petWindows.shownWindows().filter(({ win }) => !win.isDestroyed() && win.isVisible())
    const pick = shown.find((s) => s.petId === preferred) ?? shown[shown.length - 1]
    const pet = pick ? this.d.pets.get(pick.petId) : undefined
    return pick && pet ? { petId: pick.petId, petName: pet.name } : null
  }

  // ---- pet care and talking -------------------------------------------------------------------

  private careTick(): void {
    // Locked, asleep, paused or in a full-screen app: that time doesn't count.
    if (this.locked || this.suspended || this.userPaused || this.fullscreen) return this.care.tick([])
    const now = this.behavior.snapshot()
    const pets = this.petWindows.shownWindows().map(({ petId }) => {
      const b = now.find((x) => x.petId === petId)?.behavior
      return { petId, sleeping: b === 'sleep' || b === 'lie' }
    })
    this.care.tick(pets)
  }

  /** When one of the pet's own sounds may play now (sounds on, the pet not muted, not quiet or focused...). */
  private lastSound = new Map<string, number>()

  private playSound(petId: string, event: SoundEvent): void {
    const s = this.d.settings.get().sound
    if (!s.enabled || s.volume <= 0) return
    if (this.locked || this.suspended || this.userPaused || this.fullscreen) return
    if ((s.muteWhenFocused && this.activities.focus) || (s.muteInQuietHours && this.activities.quietNow())) return
    const pet = this.d.pets.get(petId)
    if (!pet) return
    const bs = this.d.pets.behaviorSettings(pet)
    const mediaId = bs.sounds[event]
    if (bs.muted || !mediaId) return
    const media = this.d.pets.media.get(mediaId)
    if (!media || media.petId !== petId || media.kind !== 'sound') return
    // At most one sound every 3 seconds per pet.
    const t = Date.now()
    if (t - (this.lastSound.get(petId) ?? 0) < 3000) return
    this.lastSound.set(petId, t)
    this.petWindows.sound(petId, { url: this.d.pets.mediaUrl(media), volume: s.volume })
  }

  /** Feed, water, play with or pet a pet. On the desktop it reacts with its own artwork, or with hearts. */
  private careFor(petId: string, action: CareAction): PetCare | null {
    this.d.pets.require(petId)
    const result = this.care.act(petId, action)
    this.history.record(action === 'feed' ? 'fed' : action === 'water' ? 'water' : action === 'play' ? 'play' : 'interaction', {
      petId,
      detail: action === 'pet' ? 'petted' : action === 'play' ? 'played' : null,
    })
    if (this.petWindows.windowOf(petId)) {
      if (action === 'pet') this.behavior.petted(petId)
      else {
        const behavior = action === 'feed' ? 'eat' : action === 'water' ? 'drink' : 'play'
        const own = !!this.d.pets.visual(petId)?.model.behaviors[behavior]
        if (!own || !this.behavior.command(petId, behavior)) this.petWindows.effect(petId, 'hearts')
      }
    }
    this.mainWindow.send(IPC_ACTIVITIES.careChanged, result)
    return result
  }

  /** "Talk": a fixed phrase chosen by mood and personality (AI chat, when set up, is separate). */
  private talk(petId: string): void {
    const pet = this.d.pets.require(petId)
    if (this.d.settings.get().companion.enabled) {
      // The AI companion is on: open the chat with this pet.
      this.openApp({ page: 'companion', petId })
      return
    }
    const care = this.care.get(petId)
    const text = talkLine(care?.mood ?? null, this.d.pets.profileOf(pet).personality)
    this.activities.say(petId, pet.name, text, { type: 'talk', petId })
  }

  private activitiesChanged(): void {
    this.behavior.setFocus(this.activities.focus)
    this.checkToy()
    this.mainWindow.send(IPC_ACTIVITIES.changed, this.activities.status())
    this.presentBubble()
    this.refreshTray()
  }

  /**
   * Show the oldest waiting message: in a speech bubble above a pet that's on screen, or, if no pet
   * is on screen (or bubbles are off), once as a Windows notification. It stays on the Activities page
   * until answered either way.
   */
  private presentBubble(): void {
    const head = this.activities.head()
    const set = this.d.settings.get().reminders
    if (!head) {
      this.bubble.show(null)
      this.spokenBubble = null
      return
    }
    const snd = this.d.settings.get().sound
    head.chime =
      snd.enabled &&
      snd.messageChime &&
      !(snd.muteWhenFocused && this.activities.focus) &&
      !(snd.muteInQuietHours && this.activities.quietNow())
    if (set.bubbles) {
      if (!head.petId || !this.bubble.show(head)) {
        const who = this.speaker(head.petId)
        if (who) Object.assign(head, who)
      }
      if (head.petId && this.bubble.show(head)) {
        if (this.spokenBubble !== head.id) {
          this.spokenBubble = head.id
          this.behavior.speak(head.petId)
          this.playSound(head.petId, 'talk')
        }
        return
      }
    } else {
      this.bubble.show(null)
    }
    if (!set.systemNotifications || this.notified.has(head.id) || !Notification.isSupported()) return
    this.notified.add(head.id)
    const n = new Notification({ title: head.petName ? `${head.petName}: ${head.title}` : head.title, body: head.text, silent: false })
    n.on('click', () => this.openApp('activities'))
    n.show()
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
      if (!next.display.petVisible && this.playroom.kind) this.playroom.stop('pets hidden')
      this.playroom.settingsChanged()
    }
    if (JSON.stringify(next.startup) !== JSON.stringify(prev.startup)) this.applyLoginItem()
    if (JSON.stringify(next.activity) !== JSON.stringify(prev.activity)) {
      this.behavior.setActivity(next.activity)
      this.wallpapers.setActivity(next.activity)
    }
    this.wallpapers.settingsChanged(next, prev)
    if (JSON.stringify(next.performance) !== JSON.stringify(prev.performance)) this.applyPerformance()
    if (JSON.stringify(next.reminders) !== JSON.stringify(prev.reminders) || next.activity.quietHours !== prev.activity.quietHours) this.activitiesChanged()
    if (next.history.retentionDays !== prev.history.retentionDays) this.history.prune()
    if (next.companion.saveHistory !== prev.companion.saveHistory) this.companion.historySettingChanged(next.companion.saveHistory)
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
      commit: BUILD_COMMIT,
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
    updateSettings: (patch) => {
      // Agreeing to send chats online is recorded only through its own prompt, with the time.
      const companion = patch && typeof patch === 'object' ? (patch as { companion?: unknown }).companion : undefined
      if (companion && typeof companion === 'object' && 'consent' in companion) throw new Error('Request refused.')
      return this.d.settings.update(patch)
    },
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
      this.activities.petRemoved(id)
      this.companion.petRemoved(id)
      this.generation.petRemoved(id)
      await this.d.pets.delete(id)
      this.d.wallpapers.repo.removePet(id)
      this.wallpapers.sync()
      this.syncPetWindows()
      this.mainWindow.send(IPC.petsChanged)
      this.refreshTray()
    },
    importSound: async (id, path) => {
      await this.d.pets.addSound(id, path)
      this.petChanged(id)
      return this.detail(id)
    },
    assignSound: (id, event, mediaId) => {
      this.d.pets.assignSound(id, event, mediaId)
      this.petChanged(id)
      return this.detail(id)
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
    toy: () => this.playroom.kind,
    toyBlocked: () => this.toyBlocked(),
    startToy: (petId, kind) =>
      this.guardMenu(() => {
        const why = this.toyBlocked()
        if (why) throw new Error(`${why}: toys are put away for now.`)
        if (!this.playroom.start(kind, petId)) throw new Error('That pet is not on the screen.')
        this.history.record('play', { petId, detail: kind })
      }),
    stopToy: () => this.playroom.stop('put away'),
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
    focusTimerRunning: () => this.activities.status().pomodoro.phase !== 'idle',
    careFor: (petId, action) => this.guardMenu(() => void this.careFor(petId, action)),
    talk: (petId) => this.guardMenu(() => this.talk(petId)),
    setFocusTimer: (on) => this.activities.pomodoro(on ? 'start-focus' : 'stop'),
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
