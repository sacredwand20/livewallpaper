import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC } from '@mypet/shared-types/ipc-channels'
import type { OverlayUpdate, PetHostApi } from '@mypet/shared-types'

/** Bridge for the transparent pet window. It can only report pointer activity and read its pet. */
const api: PetHostApi = {
  init: () => ipcRenderer.invoke(IPC.overlayInit),
  setHover: (over) => ipcRenderer.send(IPC.overlayHover, over === true),
  dragStart: () => ipcRenderer.send(IPC.overlayDragStart),
  dragEnd: () => ipcRenderer.send(IPC.overlayDragEnd),
  contextMenu: () => ipcRenderer.send(IPC.overlayContextMenu),
  wheelResize: (direction) => ipcRenderer.send(IPC.overlayWheelResize, direction === 1 ? 1 : -1),
  petted: () => ipcRenderer.send(IPC.overlayPetted),
  poke: () => ipcRenderer.send(IPC.overlayPoke),
  ready: () => ipcRenderer.send(IPC.overlayReady),
  onUpdate: (cb) => {
    const listener = (_e: IpcRendererEvent, update: OverlayUpdate): void => cb(update)
    ipcRenderer.on(IPC.overlayUpdate, listener)
    return () => ipcRenderer.removeListener(IPC.overlayUpdate, listener)
  },
}

contextBridge.exposeInMainWorld('petHost', api)
