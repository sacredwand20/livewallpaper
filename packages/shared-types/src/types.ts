import type { InteractionMode, Settings, SettingsPatch } from './settings'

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
  /** mypet-asset:// URL of the pet's main transparent image. */
  previewUrl: string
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
  platform: string
  milestone: string
  dataDir: string
  recoveryShortcut: string
  recoveryShortcutRegistered: boolean
  /** True where transparent areas around the pet can pass clicks through (Windows, macOS). */
  clickThroughSupported: boolean
  /** True where "start with Windows" can be configured. */
  launchAtLoginSupported: boolean
}

export type AppPage = 'home' | 'pets' | 'settings' | 'help'

/** Hit testing used by the overlay: per-pixel alpha, or the whole window where forwarding is unsupported. */
export type HitTestMode = 'alpha' | 'window'

export interface OverlayInit {
  petId: string
  name: string
  imageUrl: string
  opacity: number
  interaction: InteractionMode
  hitTestMode: HitTestMode
}

export interface OverlayUpdate {
  opacity?: number
  interaction?: InteractionMode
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
  onNavigate(cb: (page: AppPage) => void): () => void
}

/** API exposed to the transparent pet window by its preload script. */
export interface PetHostApi {
  init(): Promise<OverlayInit>
  setHover(over: boolean): void
  dragStart(): void
  dragEnd(): void
  contextMenu(): void
  wheelResize(direction: 1 | -1): void
  ready(): void
  onUpdate(cb: (update: OverlayUpdate) => void): () => void
}
