import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_WALLPAPER as W } from '@mypet/shared-types/ipc-channels'
import type { WallpaperHostApi, WallpaperUpdate } from '@mypet/shared-types'

/** Bridge for the live wallpaper page. It can only report what the mouse did to its pets. */
const api: WallpaperHostApi = {
  init: () => ipcRenderer.invoke(W.pageInit),
  ready: () => ipcRenderer.send(W.pageReady),
  hover: (petId, over) => ipcRenderer.send(W.pageHover, { petId: String(petId), over: over === true }),
  petted: (petId) => ipcRenderer.send(W.pagePetted, { petId: String(petId) }),
  poke: (petId) => ipcRenderer.send(W.pagePoke, { petId: String(petId) }),
  onUpdate: (cb) => {
    const listener = (_e: IpcRendererEvent, update: WallpaperUpdate): void => cb(update)
    ipcRenderer.on(W.pageUpdate, listener)
    return () => ipcRenderer.removeListener(W.pageUpdate, listener)
  },
}

contextBridge.exposeInMainWorld('wallpaperHost', api)
