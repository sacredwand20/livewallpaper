import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { z } from 'zod'
import {
  AnimationImportRequestSchema,
  AnimationPatchSchema,
  BEHAVIORS,
  BehaviorAssignmentSchema,
  FrameDataImportSchema,
  VideoAnimationRequestSchema,
  BooleanSchema,
  CropRectSchema,
  FilePickKindSchema,
  IPC,
  IPC_PETS,
  MaskBytesSchema,
  PathListSchema,
  PetBehaviorPatchSchema,
  PetIdSchema,
  PetProfilePatchSchema,
  PetProfileSchema,
  PlacementUpdateSchema,
  PoseEditSchema,
  PoseMetaSchema,
  SOUND_EVENTS,
  UuidSchema,
  type SoundEvent,
  WheelDirectionSchema,
  type AddMediaResult,
  type AnimationImportRequest,
  type AnimationPatch,
  type AppInfo,
  type BehaviorAssignment,
  type Behavior,
  type CropRect,
  type DisplayInfo,
  type EngineStatus,
  type FilePickKind,
  type FrameDataImport,
  type JobInfo,
  type PetBehaviorSettings,
  type PetDetail,
  type PetPlacement,
  type PetProfile,
  type PetProfilePatch,
  type PetSummary,
  type PoseMeta,
  type Settings,
  type VideoAnimationRequest,
} from '@mypet/shared-types'
import type { PetActivity } from '@mypet/shared-types'
import { isPageUrl, type PageName } from './pages'
import type { PoseEdit } from './services/processing-service'
import type { PetWindowManager } from './windows/pet-window'

type Awaitable<T> = T | Promise<T>

/** What the main app window may ask for. Every argument is validated before it gets here. */
export interface AppHandlers {
  isAppWindow(wc: WebContents): boolean
  getAppInfo(): AppInfo
  getSettings(): Settings
  updateSettings(patch: unknown): Settings
  listPets(): PetSummary[]
  activatePet(petId: string): void
  getPlacement(petId: string): PetPlacement
  updatePlacement(update: { petId: string; scale?: number; opacity?: number; displayKey?: string }): PetPlacement
  resetPlacement(petId: string): PetPlacement
  listDisplays(): DisplayInfo[]
  openDataFolder(): Promise<void>
  quit(): void
  // personalised pets
  getPet(petId: string): PetDetail
  createPet(profile: PetProfile): PetDetail
  updatePetProfile(petId: string, patch: PetProfilePatch): PetDetail
  updatePetBehavior(petId: string, patch: Partial<PetBehaviorSettings>): PetDetail
  deletePet(petId: string): Promise<void>
  duplicatePet(petId: string): Promise<PetDetail>
  importSound(petId: string, path: string): Promise<PetDetail>
  assignSound(petId: string, event: SoundEvent, mediaId: string | null): PetDetail
  setPetActive(petId: string, active: boolean): void
  setPetHidden(petId: string, hidden: boolean): void
  setMainPose(petId: string, poseId: string): PetDetail
  setProfilePose(petId: string, poseId: string): PetDetail
  assignBehavior(petId: string, behavior: Behavior, assignment: BehaviorAssignment | null): PetDetail
  pickFiles(kind: FilePickKind): Promise<string[]>
  addPhotos(petId: string, paths: string[]): Promise<AddMediaResult>
  editPose(poseId: string, edit: PoseEdit): Promise<void>
  saveMask(poseId: string, png: Uint8Array): Promise<void>
  resetMask(poseId: string): Promise<void>
  cropPose(poseId: string, crop: CropRect | null): Promise<void>
  retryPose(poseId: string): Awaitable<void>
  replacePose(poseId: string, path: string): Promise<void>
  deletePose(poseId: string): Promise<void>
  updatePose(poseId: string, meta: PoseMeta): void
  listJobs(): JobInfo[]
  cancelJob(jobId: string): void
  engineStatus(): Promise<EngineStatus>
  // videos and animations
  addVideos(petId: string, paths: string[]): Promise<AddMediaResult>
  deleteMedia(mediaId: string): Promise<void>
  createVideoAnimation(petId: string, request: VideoAnimationRequest): Promise<string>
  importAnimation(petId: string, request: AnimationImportRequest): Promise<string>
  importAnimationFrames(petId: string, data: FrameDataImport): Promise<string>
  updateAnimation(animationId: string, patch: AnimationPatch): void
  retryAnimation(animationId: string): void
  deleteAnimation(animationId: string): Promise<void>
  previewBehavior(petId: string, behavior: Behavior): void
  petActivity(): PetActivity[]
}

/** Only our own top-level page, in our own window, may call the API. */
export function trusted(event: IpcMainEvent | IpcMainInvokeEvent, page: PageName, isOurWindow: (wc: WebContents) => boolean): boolean {
  const frame = event.senderFrame
  return !!frame && frame.parent === null && isPageUrl(frame.url, page) && isOurWindow(event.sender)
}

const BehaviorSchema = z.enum(BEHAVIORS)

export function registerIpc(app: AppHandlers, pets: PetWindowManager): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', app.isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }

  handle(IPC.appGetInfo, () => app.getAppInfo())
  handle(IPC.settingsGet, () => app.getSettings())
  handle(IPC.settingsUpdate, (patch) => app.updateSettings(patch))
  handle(IPC.petsList, () => app.listPets())
  handle(IPC.petsActivate, (id) => app.activatePet(PetIdSchema.parse(id)))
  handle(IPC.placementGet, (id) => app.getPlacement(PetIdSchema.parse(id)))
  handle(IPC.placementUpdate, (update) => app.updatePlacement(PlacementUpdateSchema.parse(update)))
  handle(IPC.placementReset, (id) => app.resetPlacement(PetIdSchema.parse(id)))
  handle(IPC.displaysList, () => app.listDisplays())
  handle(IPC.appOpenDataFolder, () => app.openDataFolder())
  handle(IPC.appQuit, () => app.quit())

  const P = IPC_PETS
  handle(P.petGet, (id) => app.getPet(PetIdSchema.parse(id)))
  handle(P.petCreate, (profile) => app.createPet(PetProfileSchema.parse(profile)))
  handle(P.petUpdateProfile, (id, patch) => app.updatePetProfile(PetIdSchema.parse(id), PetProfilePatchSchema.parse(patch)))
  handle(P.petUpdateBehavior, (id, patch) => app.updatePetBehavior(PetIdSchema.parse(id), PetBehaviorPatchSchema.parse(patch)))
  handle(P.petDelete, (id) => app.deletePet(PetIdSchema.parse(id)))
  handle(P.petDuplicate, (id) => app.duplicatePet(PetIdSchema.parse(id)))
  handle(P.soundImport, (id, path) => app.importSound(PetIdSchema.parse(id), z.string().min(1).max(4096).parse(path)))
  handle(P.soundAssign, (id, event, mediaId) => app.assignSound(PetIdSchema.parse(id), z.enum(SOUND_EVENTS).parse(event), UuidSchema.nullable().parse(mediaId)))
  handle(P.petSetActive, (id, on) => app.setPetActive(PetIdSchema.parse(id), BooleanSchema.parse(on)))
  handle(P.petSetHidden, (id, on) => app.setPetHidden(PetIdSchema.parse(id), BooleanSchema.parse(on)))
  handle(P.petSetMainPose, (id, pose) => app.setMainPose(PetIdSchema.parse(id), UuidSchema.parse(pose)))
  handle(P.petSetProfilePose, (id, pose) => app.setProfilePose(PetIdSchema.parse(id), UuidSchema.parse(pose)))
  handle(P.petAssignBehavior, (id, behavior, assignment) =>
    app.assignBehavior(PetIdSchema.parse(id), BehaviorSchema.parse(behavior), BehaviorAssignmentSchema.parse(assignment)),
  )
  handle(P.filesPick, (kind) => app.pickFiles(FilePickKindSchema.parse(kind)))
  handle(P.mediaAddPhotos, (id, paths) => app.addPhotos(PetIdSchema.parse(id), PathListSchema.parse(paths)))
  handle(P.poseEdit, (id, edit) => app.editPose(UuidSchema.parse(id), PoseEditSchema.parse(edit)))
  handle(P.poseSaveMask, (id, png) => app.saveMask(UuidSchema.parse(id), MaskBytesSchema.parse(png)))
  handle(P.poseResetMask, (id) => app.resetMask(UuidSchema.parse(id)))
  handle(P.poseCrop, (id, crop) => app.cropPose(UuidSchema.parse(id), CropRectSchema.nullable().parse(crop)))
  handle(P.poseRetry, (id) => app.retryPose(UuidSchema.parse(id)))
  handle(P.poseReplace, (id, path) => app.replacePose(UuidSchema.parse(id), z.string().min(1).max(4096).parse(path)))
  handle(P.poseDelete, (id) => app.deletePose(UuidSchema.parse(id)))
  handle(P.poseUpdate, (id, meta) => app.updatePose(UuidSchema.parse(id), PoseMetaSchema.parse(meta)))
  handle(P.jobsList, () => app.listJobs())
  handle(P.jobsCancel, (id) => app.cancelJob(UuidSchema.parse(id)))
  handle(P.engineStatus, () => app.engineStatus())
  handle(P.mediaAddVideos, (id, paths) => app.addVideos(PetIdSchema.parse(id), PathListSchema.parse(paths)))
  handle(P.mediaDelete, (id) => app.deleteMedia(UuidSchema.parse(id)))
  handle(P.animFromVideo, (id, req) => app.createVideoAnimation(PetIdSchema.parse(id), VideoAnimationRequestSchema.parse(req)))
  handle(P.animImport, (id, req) => app.importAnimation(PetIdSchema.parse(id), AnimationImportRequestSchema.parse(req)))
  handle(P.animImportFrames, (id, data) => app.importAnimationFrames(PetIdSchema.parse(id), FrameDataImportSchema.parse(data)))
  handle(P.animUpdate, (id, patch) => app.updateAnimation(UuidSchema.parse(id), AnimationPatchSchema.parse(patch)))
  handle(P.animRetry, (id) => app.retryAnimation(UuidSchema.parse(id)))
  handle(P.animDelete, (id) => app.deleteAnimation(UuidSchema.parse(id)))
  handle(P.petPreviewBehavior, (id, behavior) => app.previewBehavior(PetIdSchema.parse(id), BehaviorSchema.parse(behavior)))
  handle(P.petActivity, () => app.petActivity())

  // ---- pet windows ----
  const isPetWindow = (wc: WebContents): boolean => !!pets.findByWebContents(wc)
  const petState = (event: IpcMainEvent | IpcMainInvokeEvent) =>
    trusted(event, 'pet', isPetWindow) ? pets.findByWebContents(event.sender) : undefined

  ipcMain.handle(IPC.overlayInit, (event) => {
    const state = petState(event)
    if (!state) throw new Error('Request refused.')
    return pets.initFor(state)
  })
  const on = (channel: string, fn: (state: NonNullable<ReturnType<typeof petState>>, arg: unknown) => void): void => {
    ipcMain.on(channel, (event, arg) => {
      const state = petState(event)
      if (state) fn(state, arg)
    })
  }
  on(IPC.overlayReady, (s) => pets.handleReady(s))
  on(IPC.overlayHover, (s, over) => {
    const v = BooleanSchema.safeParse(over)
    if (v.success) pets.handleHover(s, v.data)
  })
  on(IPC.overlayDragStart, (s) => pets.startDrag(s))
  on(IPC.overlayDragEnd, (s) => pets.stopDrag(s, true))
  on(IPC.overlayContextMenu, (s) => pets.handleContextMenu(s))
  on(IPC.overlayPetted, (s) => pets.handlePetted(s))
  on(IPC.overlayPoke, (s) => pets.handlePoke(s))
  on(IPC.overlayWheelResize, (s, dir) => {
    const v = WheelDirectionSchema.safeParse(dir)
    if (v.success) pets.handleWheel(s, v.data)
  })
}
