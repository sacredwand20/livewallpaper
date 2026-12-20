import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { z } from 'zod'
import {
  BooleanSchema,
  IPC_WALLPAPER as W,
  UuidSchema,
  WallpaperAssignSchema,
  WallpaperCreateSchema,
  WallpaperPatchSchema,
  WallpaperPetEventSchema,
  type WallpaperCreate,
  type WallpaperPatch,
  type WallpaperPetActivity,
  type WallpaperProfile,
  type WallpaperStatus,
} from '@mypet/shared-types'
import { trusted } from './ipc'
import type { WallpaperManager } from './windows/wallpaper-window'

/** What the app page may ask about live wallpapers. Arguments are validated before they get here. */
export interface WallpaperHandlers {
  isAppWindow(wc: WebContents): boolean
  status(): WallpaperStatus
  list(): WallpaperProfile[]
  create(input: WallpaperCreate): WallpaperProfile
  importFile(path: string): Promise<{ profile: WallpaperProfile; duplicate: boolean }>
  update(id: string, patch: WallpaperPatch): WallpaperProfile
  delete(id: string): Promise<void>
  assign(displayKey: string, profileId: string | null): WallpaperStatus
  setEnabled(on: boolean): WallpaperStatus
  preview(id: string | null): void
  setWindowsWallpaper(id: string): Promise<WallpaperStatus>
  restoreOriginal(): Promise<WallpaperStatus>
  activity(): WallpaperPetActivity[]
}

export function registerWallpaperIpc(h: WallpaperHandlers, mgr: WallpaperManager): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', h.isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }
  handle(W.status, () => h.status())
  handle(W.list, () => h.list())
  handle(W.create, (input) => h.create(WallpaperCreateSchema.parse(input)))
  handle(W.importFile, (path) => h.importFile(z.string().min(1).max(4096).parse(path)))
  handle(W.update, (id, patch) => h.update(UuidSchema.parse(id), WallpaperPatchSchema.parse(patch)))
  handle(W.delete, (id) => h.delete(UuidSchema.parse(id)))
  handle(W.assign, (a) => {
    const { displayKey, profileId } = WallpaperAssignSchema.parse(a)
    return h.assign(displayKey, profileId)
  })
  handle(W.setEnabled, (on) => h.setEnabled(BooleanSchema.parse(on)))
  handle(W.preview, (id) => h.preview(UuidSchema.nullable().parse(id)))
  handle(W.setWindowsWallpaper, (id) => h.setWindowsWallpaper(UuidSchema.parse(id)))
  handle(W.restoreOriginal, () => h.restoreOriginal())
  handle(W.activity, () => h.activity())

  // ---- the wallpaper page ----
  const surface = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    const s = mgr.findByWebContents(event.sender)
    return s && trusted(event, 'wallpaper', () => true) ? s : undefined
  }
  ipcMain.handle(W.pageInit, (event) => {
    const s = surface(event)
    if (!s) throw new Error('Request refused.')
    return mgr.initFor(s)
  })
  ipcMain.on(W.pageReady, (event) => {
    const s = surface(event)
    if (s) mgr.handleReady(s)
  })
  const petEvent = (channel: string, fn: (s: NonNullable<ReturnType<typeof surface>>, petId: string, over: boolean) => void): void => {
    ipcMain.on(channel, (event, arg) => {
      const s = surface(event)
      const v = WallpaperPetEventSchema.safeParse(arg)
      if (s && v.success) fn(s, v.data.petId, v.data.over === true)
    })
  }
  petEvent(W.pageHover, (s, id, over) => mgr.handleHover(s, id, over))
  petEvent(W.pagePetted, (s, id) => mgr.handlePetted(s, id))
  petEvent(W.pagePoke, (s, id) => mgr.handlePoke(s, id))
}
