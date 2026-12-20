import type { InteractionMode, Settings, SettingsPatch } from './settings'
import type { WallpaperCreate, WallpaperPatch, WallpaperProfile, WallpaperStatus } from './wallpaper'
import type {
  AnimationImportRequest,
  AnimationPatch,
  Behavior,
  BehaviorAssignment,
  FrameDataImport,
  PetBehaviorSettings,
  PetDetail,
  PetProfile,
  PetProfilePatch,
  PoseMeta,
  SoundEvent,
  VideoAnimationRequest,
  VisualKind,
  VisualModel,
} from './pets'
import type { FilePickKind } from './ipc'
import type {
  ActivitiesStatus,
  BubbleAction,
  PomodoroAction,
  Reminder,
  ReminderCreate,
  ReminderPatch,
  TaskCreate,
  TaskItem,
  TaskPatch,
} from './activities'
import type { CareAction, PetCare } from './care'
import type { AppUsage, PerformanceProfile } from './performance'
import type { BackupStatus, ExportResult, PetImportResult, RestoreCheck } from './backup'
import type { HistoryQuery, HistoryResult } from './history'
import type { SpeechModel, SpeechResult, SpeechStatus } from './speech'
import type { ComfyCheck, GenerationRequest, GenerationStatus, LocalHardware, WorkflowInfo } from './generation'
import type { ChatMessage, ChatProvider, ChatReply, CloudProvider, CompanionStatus, ConnectionTest, MemoryNote } from './companion'

export interface Point {
  x: number
  y: number
}
export interface Size {
  width: number
  height: number
}
export interface Rect extends Point, Size {}

export type PetOrigin = 'user' | 'builtin'

export interface PetSummary {
  id: string
  name: string
  species: string
  origin: PetOrigin
  isActive: boolean
  isHidden: boolean
  /** mypet-asset:// URL of the pet's main transparent image, or null while it's still being made. */
  previewUrl: string | null
  /** True when the pet has at least one finished cut-out or animation to show. */
  ready: boolean
  /** True while photos or videos are still being processed. */
  processing: boolean
  visualKind: VisualKind
  poseCount: number
  animationCount: number
  /** Short note shown under the name, e.g. the licence of a sample pet. */
  note: string | null
  createdAt: string
}

export interface PetPlacement {
  petId: string
  displayKey: string | null
  xNorm: number
  yNorm: number
  scale: number
  opacity: number
}

export interface PlacementUpdate {
  petId: string
  scale?: number
  opacity?: number
  displayKey?: string
}

export interface DisplayInfo {
  key: string
  label: string
  primary: boolean
  scaleFactor: number
  bounds: Rect
  workArea: Rect
}

export interface AppInfo {
  name: string
  version: string
  /** The git commit this build was made from. */
  commit: string
  platform: string
  milestone: string
  dataDir: string
  recoveryShortcut: string
  recoveryShortcutRegistered: boolean
  /** True where transparent areas around the pet can pass clicks through (Windows, macOS). */
  clickThroughSupported: boolean
  /** True where "start with Windows" can be configured. */
  launchAtLoginSupported: boolean
  /** True where the Windows desktop helper is installed (Desktop Only mode, live wallpaper, full-screen detection). */
  desktopHelperAvailable: boolean
}

export type AppPage = 'home' | 'pets' | 'create' | 'pet' | 'studio' | 'wallpapers' | 'activities' | 'companion' | 'settings' | 'help'

/** Where the main window should go (sent by the tray or a pet's menu). */
export interface NavTarget {
  page: AppPage
  petId?: string
}

/** Hit testing used by the overlay: per-pixel alpha, or the whole window where forwarding is unsupported. */
export type HitTestMode = 'alpha' | 'window'

export interface OverlayInit {
  petId: string
  name: string
  model: VisualModel
  scale: number
  opacity: number
  interaction: InteractionMode
  hitTestMode: HitTestMode
  perf: PerformanceProfile
}

export interface OverlayUpdate {
  opacity?: number
  interaction?: InteractionMode
  scale?: number
  model?: VisualModel
  name?: string
  /** What the pet should do now (sent by the behaviour engine). */
  play?: { behavior: Behavior; facing?: 'left' | 'right'; once?: boolean }
  /** A short visual reaction drawn over the pet (e.g. hearts when it is petted). */
  effect?: 'hearts'
  /** Play one of the pet's own sounds. */
  sound?: { url: string; volume: number }
  /** True while the window is being moved across the screen by the behaviour engine. */
  moving?: boolean
  /** Short message shown in a speech bubble next to the pet. */
  bubble?: { text: string; ms: number } | null
  paused?: boolean
  maxFps?: number
  perf?: PerformanceProfile
}

/** API exposed to the main app window by its preload script. */
export interface MyPetApi {
  getAppInfo(): Promise<AppInfo>
  getSettings(): Promise<Settings>
  updateSettings(patch: SettingsPatch): Promise<Settings>
  listPets(): Promise<PetSummary[]>
  activatePet(petId: string): Promise<void>
  getPlacement(petId: string): Promise<PetPlacement>
  updatePlacement(update: PlacementUpdate): Promise<PetPlacement>
  resetPlacement(petId: string): Promise<PetPlacement>
  listDisplays(): Promise<DisplayInfo[]>
  openDataFolder(): Promise<void>
  quit(): Promise<void>
  onSettingsChanged(cb: (settings: Settings) => void): () => void
  onPetsChanged(cb: () => void): () => void
  onPlacementChanged(cb: (placement: PetPlacement) => void): () => void
  onNavigate(cb: (target: NavTarget) => void): () => void
  // ---- personalised pets ----
  getPet(petId: string): Promise<PetDetail>
  createPet(profile: PetProfile): Promise<PetDetail>
  updatePetProfile(petId: string, patch: PetProfilePatch): Promise<PetDetail>
  updatePetBehavior(petId: string, patch: Partial<PetBehaviorSettings>): Promise<PetDetail>
  deletePet(petId: string): Promise<void>
  /** Add one of your own sounds to a pet (MP3, WAV, OGG, M4A or FLAC, up to 10 MB). */
  importSound(petId: string, path: string): Promise<PetDetail>
  /** Use one of the pet's sounds for a moment (null: no sound). */
  assignSound(petId: string, event: SoundEvent, mediaId: string | null): Promise<PetDetail>
  /** Copy one of the user's pets, with its own copies of every photo, cut-out and animation. */
  duplicatePet(petId: string): Promise<PetDetail>
  setPetActive(petId: string, active: boolean): Promise<void>
  setPetHidden(petId: string, hidden: boolean): Promise<void>
  setMainPose(petId: string, poseId: string): Promise<PetDetail>
  setProfilePose(petId: string, poseId: string): Promise<PetDetail>
  assignBehavior(petId: string, behavior: Behavior, assignment: BehaviorAssignment | null): Promise<PetDetail>
  /** Open a file chooser; returns the chosen paths (empty if cancelled). */
  pickFiles(kind: FilePickKind): Promise<string[]>
  /** Path of a file dropped onto the page. */
  pathForFile(file: File): string
  addPhotos(petId: string, paths: string[]): Promise<AddMediaResult>
  editPose(poseId: string, edit: { softness?: number; edgeShift?: number; keep?: number[] | null }): Promise<void>
  saveMask(poseId: string, png: Uint8Array): Promise<void>
  resetMask(poseId: string): Promise<void>
  cropPose(poseId: string, crop: CropRect | null): Promise<void>
  retryPose(poseId: string): Promise<void>
  replacePose(poseId: string, path: string): Promise<void>
  deletePose(poseId: string): Promise<void>
  updatePose(poseId: string, meta: PoseMeta): Promise<void>
  listJobs(): Promise<JobInfo[]>
  cancelJob(jobId: string): Promise<void>
  engineStatus(): Promise<EngineStatus>
  onJobsChanged(cb: (jobs: JobInfo[]) => void): () => void
  onPetChanged(cb: (petId: string) => void): () => void
  // ---- videos and animations ----
  addVideos(petId: string, paths: string[]): Promise<AddMediaResult>
  /** Delete the app's copy of a video (animations already made from it are kept). */
  deleteMedia(mediaId: string): Promise<void>
  /** Start making an animation from part of a video; returns the new animation's id. */
  createVideoAnimation(petId: string, request: VideoAnimationRequest): Promise<string>
  importAnimation(petId: string, request: AnimationImportRequest): Promise<string>
  importAnimationFrames(petId: string, data: FrameDataImport): Promise<string>
  updateAnimation(animationId: string, patch: AnimationPatch): Promise<void>
  retryAnimation(animationId: string): Promise<void>
  deleteAnimation(animationId: string): Promise<void>
  /** Show a behaviour on the desktop for a few seconds (the pet must be on the desktop). */
  previewBehavior(petId: string, behavior: Behavior): Promise<void>
  /** What each pet on the desktop is doing now. */
  petActivity(): Promise<PetActivity[]>
  // live wallpapers
  wallpaperStatus(): Promise<WallpaperStatus>
  onWallpaperStatus(cb: (status: WallpaperStatus) => void): () => void
  listWallpapers(): Promise<WallpaperProfile[]>
  createWallpaper(input: WallpaperCreate): Promise<WallpaperProfile>
  importWallpaper(path: string): Promise<{ profile: WallpaperProfile; duplicate: boolean }>
  updateWallpaper(id: string, patch: WallpaperPatch): Promise<WallpaperProfile>
  deleteWallpaper(id: string): Promise<void>
  assignWallpaper(displayKey: string, profileId: string | null): Promise<WallpaperStatus>
  setWallpaperEnabled(on: boolean): Promise<WallpaperStatus>
  /** Open (or, with null, close) a preview window. */
  previewWallpaper(id: string | null): Promise<void>
  setWindowsWallpaper(id: string): Promise<WallpaperStatus>
  restoreOriginalWallpaper(): Promise<WallpaperStatus>
  wallpaperActivity(): Promise<WallpaperPetActivity[]>

  // ---- reminders, tasks, focus timer ----
  activitiesStatus(): Promise<ActivitiesStatus>
  onActivitiesChanged(cb: (s: ActivitiesStatus) => void): () => void
  createReminder(input: ReminderCreate): Promise<Reminder>
  updateReminder(id: string, patch: ReminderPatch): Promise<Reminder>
  deleteReminder(id: string): Promise<void>
  createTask(input: TaskCreate): Promise<TaskItem>
  updateTask(id: string, patch: TaskPatch): Promise<TaskItem>
  deleteTask(id: string): Promise<void>
  clearDoneTasks(): Promise<number>
  pomodoro(action: PomodoroAction): Promise<ActivitiesStatus>
  setFocus(on: boolean): Promise<ActivitiesStatus>
  bubbleAct(id: string, action: BubbleAction): Promise<void>
  /** Show a sample message so you can see where bubbles appear. */
  testBubble(): Promise<void>
  /** A pet's needs (null when pet care is off). */
  getCare(petId: string): Promise<PetCare | null>
  /** Feed, water, play with or pet a pet: it reacts on the desktop if it's there. */
  careFor(petId: string, action: CareAction): Promise<PetCare | null>

  // ---- AI companion chat (optional) ----
  companionStatus(): Promise<CompanionStatus>
  /** Saved with the operating system's protection. The key is never sent back to the page. */
  setApiKey(provider: CloudProvider, key: string): Promise<CompanionStatus>
  deleteApiKey(provider: CloudProvider): Promise<CompanionStatus>
  /** Record (or withdraw) the user's agreement to send chats to an online provider. */
  setChatConsent(provider: CloudProvider, agreed: boolean): Promise<CompanionStatus>
  testChatProvider(provider: ChatProvider): Promise<ConnectionTest>
  chatHistory(petId: string): Promise<ChatMessage[]>
  sendChat(petId: string, text: string): Promise<ChatReply>
  cancelChat(petId: string): Promise<void>
  /** One pet's chat, or every chat with null. */
  clearChatHistory(petId: string | null): Promise<void>
  memoryList(): Promise<MemoryNote[]>
  memoryAdd(text: string): Promise<MemoryNote>
  memoryDelete(id: string): Promise<void>
  memoryClear(): Promise<void>

  // ---- help: what MyPet uses now, and a diagnostic report (made here, saved only where the user chooses) ----
  appUsage(): Promise<AppUsage>
  /** Builds the report and returns its full text for the user to read first. */
  diagnosticReport(): Promise<string>
  /** Saves the report just shown. Returns where, or null when cancelled. */
  saveDiagnosticReport(): Promise<string | null>

  // ---- activity history (local; nothing outside MyPet is recorded) ----
  historyQuery(query: HistoryQuery): Promise<HistoryResult>
  /** Removes every entry; returns how many. */
  historyClear(): Promise<number>

  // ---- voice input (optional, offline, push-to-talk) ----
  speechStatus(): Promise<SpeechStatus>
  /** Download a speech model (only after the user chose to), checked against its published hash. */
  speechDownload(model: SpeechModel): Promise<SpeechStatus>
  speechCancelDownload(): Promise<SpeechStatus>
  speechRemove(model: SpeechModel): Promise<SpeechStatus>
  /** Called when the microphone button is pressed: allows one microphone request for a few seconds. */
  speechArm(): Promise<boolean>
  /** 16 kHz mono samples of one recording; they're transcribed and deleted, never stored or sent. */
  speechTranscribe(samples: Float32Array): Promise<SpeechResult>
  onSpeechChanged(cb: (status: SpeechStatus) => void): () => void

  // ---- backup and pet packages (files are chosen in the app's own dialogs) ----
  backupStatus(): Promise<BackupStatus>
  exportPet(petId: string): Promise<ExportResult>
  importPet(): Promise<PetImportResult>
  importPendingPet(): Promise<PetImportResult>
  createBackup(): Promise<ExportResult>
  chooseRestore(): Promise<RestoreCheck>
  /** Restarts the app to apply the checked backup. */
  confirmRestore(): Promise<void>
  cancelRestore(): Promise<void>

  // ---- AI animation generation (optional, ComfyUI on this computer) ----
  checkComfy(): Promise<ComfyCheck>
  localHardware(): Promise<LocalHardware>
  generationWorkflow(): Promise<WorkflowInfo | null>
  /** Opens a file dialog in the app; null when cancelled. */
  chooseWorkflow(): Promise<WorkflowInfo | null>
  removeWorkflow(): Promise<void>
  startGeneration(req: GenerationRequest): Promise<GenerationStatus>
  cancelGeneration(): Promise<void>
  generationStatus(): Promise<GenerationStatus>
  onGenerationChanged(cb: (s: GenerationStatus) => void): () => void
}

export interface WallpaperPetActivity {
  /** A display key, or "preview". */
  surface: string
  petId: string
  behavior: string
  walking: boolean
}

export interface PetActivity {
  petId: string
  behavior: Behavior
  walking: boolean
}

/** API exposed to the transparent pet window by its preload script. */
export interface PetHostApi {
  init(): Promise<OverlayInit>
  setHover(over: boolean): void
  dragStart(): void
  dragEnd(): void
  contextMenu(): void
  wheelResize(direction: 1 | -1): void
  /** The mouse stroked back and forth over the pet. */
  petted(): void
  /** The pet was double-clicked. */
  poke(): void
  ready(): void
  onUpdate(cb: (update: OverlayUpdate) => void): () => void
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export type JobKind = 'photo' | 'edit' | 'video' | 'import' | 'preview'

/** A background processing task (background removal, video processing...), for progress display. */
export interface JobInfo {
  id: string
  petId: string
  kind: JobKind
  targetId: string | null
  title: string
  status: JobStatus
  progress: number
  stage: string
  error: string | null
  createdAt: string
}

/** Part of a photo to keep, as fractions (0..1) of the upright photo. */
export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface AddMediaResult {
  added: number
  problems: string[]
}

export interface EngineStatus {
  available: boolean
  message: string
  details: Record<string, string>
}
