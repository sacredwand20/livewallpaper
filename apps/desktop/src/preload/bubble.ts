import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_ACTIVITIES as A } from '@mypet/shared-types/ipc-channels'
import type { Bubble, BubbleHostApi } from '@mypet/shared-types'

/** Bridge for the speech-bubble window. It can only answer the bubble it shows. */
const api: BubbleHostApi = {
  ready: () => ipcRenderer.send(A.pageReady),
  onShow: (cb) => {
    const listener = (_e: IpcRendererEvent, b: Bubble | null): void => cb(b)
    ipcRenderer.on(A.pageShow, listener)
    return () => ipcRenderer.removeListener(A.pageShow, listener)
  },
  act: (id, action) => ipcRenderer.send(A.pageAct, { id: String(id), action: String(action) }),
  resize: (height) => ipcRenderer.send(A.pageResize, Number(height)),
}

contextBridge.exposeInMainWorld('bubbleHost', api)
