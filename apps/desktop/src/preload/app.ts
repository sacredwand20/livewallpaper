import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, IPC_PETS as P, IPC_WALLPAPER as W } from '@mypet/shared-types/ipc-channels'
import type { JobInfo, MyPetApi, NavTarget, PetPlacement, Settings, WallpaperStatus } from '@mypet/shared-types'

function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T): void => cb(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

/** The only bridge between the main app page and the rest of the system. */
const api: MyPetApi = {
  getAppInfo: () => invoke(IPC.appGetInfo),
  getSettings: () => invoke(IPC.settingsGet),
  updateSettings: (patch) => invoke(IPC.settingsUpdate, patch),
  listPets: () => invoke(IPC.petsList),
  activatePet: (petId) => invoke(IPC.petsActivate, petId),
  getPlacement: (petId) => invoke(IPC.placementGet, petId),
  updatePlacement: (update) => invoke(IPC.placementUpdate, update),
  resetPlacement: (petId) => invoke(IPC.placementReset, petId),
  listDisplays: () => invoke(IPC.displaysList),
  openDataFolder: () => invoke(IPC.appOpenDataFolder),
  quit: () => invoke(IPC.appQuit),
  onSettingsChanged: (cb) => subscribe<Settings>(IPC.settingsChanged, cb),
  onPetsChanged: (cb) => subscribe<void>(IPC.petsChanged, () => cb()),
  onPlacementChanged: (cb) => subscribe<PetPlacement>(IPC.placementChanged, cb),
  onNavigate: (cb) => subscribe<NavTarget>(IPC.appNavigate, cb),

  getPet: (id) => invoke(P.petGet, id),
  createPet: (profile) => invoke(P.petCreate, profile),
  updatePetProfile: (id, patch) => invoke(P.petUpdateProfile, id, patch),
  updatePetBehavior: (id, patch) => invoke(P.petUpdateBehavior, id, patch),
  deletePet: (id) => invoke(P.petDelete, id),
  duplicatePet: (id) => invoke(P.petDuplicate, id),
  setPetActive: (id, on) => invoke(P.petSetActive, id, on),
  setPetHidden: (id, on) => invoke(P.petSetHidden, id, on),
  setMainPose: (id, pose) => invoke(P.petSetMainPose, id, pose),
  setProfilePose: (id, pose) => invoke(P.petSetProfilePose, id, pose),
  assignBehavior: (id, behavior, assignment) => invoke(P.petAssignBehavior, id, behavior, assignment),
  pickFiles: (kind) => invoke(P.filesPick, kind),
  pathForFile: (file) => webUtils.getPathForFile(file),
  addPhotos: (id, paths) => invoke(P.mediaAddPhotos, id, paths),
  editPose: (id, edit) => invoke(P.poseEdit, id, edit),
  saveMask: (id, png) => invoke(P.poseSaveMask, id, png),
  resetMask: (id) => invoke(P.poseResetMask, id),
  cropPose: (id, crop) => invoke(P.poseCrop, id, crop),
  retryPose: (id) => invoke(P.poseRetry, id),
  replacePose: (id, path) => invoke(P.poseReplace, id, path),
  deletePose: (id) => invoke(P.poseDelete, id),
  updatePose: (id, meta) => invoke(P.poseUpdate, id, meta),
  listJobs: () => invoke(P.jobsList),
  cancelJob: (id) => invoke(P.jobsCancel, id),
  engineStatus: () => invoke(P.engineStatus),
  onJobsChanged: (cb) => subscribe<JobInfo[]>(P.jobsChanged, cb),
  onPetChanged: (cb) => subscribe<string>(P.petChanged, cb),
  addVideos: (id, paths) => invoke(P.mediaAddVideos, id, paths),
  deleteMedia: (id) => invoke(P.mediaDelete, id),
  createVideoAnimation: (id, request) => invoke(P.animFromVideo, id, request),
  importAnimation: (id, request) => invoke(P.animImport, id, request),
  importAnimationFrames: (id, data) => invoke(P.animImportFrames, id, data),
  updateAnimation: (id, patch) => invoke(P.animUpdate, id, patch),
  retryAnimation: (id) => invoke(P.animRetry, id),
  deleteAnimation: (id) => invoke(P.animDelete, id),
  previewBehavior: (id, behavior) => invoke(P.petPreviewBehavior, id, behavior),
  petActivity: () => invoke(P.petActivity),
  wallpaperStatus: () => invoke(W.status),
  onWallpaperStatus: (cb) => subscribe<WallpaperStatus>(W.statusChanged, cb),
  listWallpapers: () => invoke(W.list),
  createWallpaper: (input) => invoke(W.create, input),
  importWallpaper: (path) => invoke(W.importFile, path),
  updateWallpaper: (id, patch) => invoke(W.update, id, patch),
  deleteWallpaper: (id) => invoke(W.delete, id),
  assignWallpaper: (displayKey, profileId) => invoke(W.assign, { displayKey, profileId }),
  setWallpaperEnabled: (on) => invoke(W.setEnabled, on),
  previewWallpaper: (id) => invoke(W.preview, id),
  setWindowsWallpaper: (id) => invoke(W.setWindowsWallpaper, id),
  restoreOriginalWallpaper: () => invoke(W.restoreOriginal),
  wallpaperActivity: () => invoke(W.activity),
}

contextBridge.exposeInMainWorld('mypet', api)
