import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '@mypet/shared-types/ipc-channels'
import type { AppPage, MyPetApi, PetPlacement, Settings } from '@mypet/shared-types'

function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T): void => cb(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/** The only bridge between the main app page and the rest of the system. */
const api: MyPetApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC.appGetInfo),
  getSettings: () => ipcRenderer.invoke(IPC.settingsGet),
  updateSettings: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
  listPets: () => ipcRenderer.invoke(IPC.petsList),
  activatePet: (petId) => ipcRenderer.invoke(IPC.petsActivate, petId),
  getPlacement: (petId) => ipcRenderer.invoke(IPC.placementGet, petId),
  updatePlacement: (update) => ipcRenderer.invoke(IPC.placementUpdate, update),
  resetPlacement: (petId) => ipcRenderer.invoke(IPC.placementReset, petId),
  listDisplays: () => ipcRenderer.invoke(IPC.displaysList),
  openDataFolder: () => ipcRenderer.invoke(IPC.appOpenDataFolder),
  quit: () => ipcRenderer.invoke(IPC.appQuit),
  onSettingsChanged: (cb) => subscribe<Settings>(IPC.settingsChanged, cb),
  onPetsChanged: (cb) => subscribe<void>(IPC.petsChanged, () => cb()),
  onPlacementChanged: (cb) => subscribe<PetPlacement>(IPC.placementChanged, cb),
  onNavigate: (cb) => subscribe<AppPage>(IPC.appNavigate, cb),
}

contextBridge.exposeInMainWorld('mypet', api)
