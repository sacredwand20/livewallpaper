import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import {
  BooleanSchema,
  IPC,
  PetIdSchema,
  PlacementUpdateSchema,
  WheelDirectionSchema,
  type AppInfo,
  type DisplayInfo,
  type PetPlacement,
  type PetSummary,
  type Settings,
} from '@mypet/shared-types'
import { isPageUrl, type PageName } from './pages'
import type { PetWindowManager } from './windows/pet-window'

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
}

/** Only our own top-level page, in our own window, may call the API. */
function trusted(event: IpcMainEvent | IpcMainInvokeEvent, page: PageName, isOurWindow: (wc: WebContents) => boolean): boolean {
  const frame = event.senderFrame
  return !!frame && frame.parent === null && isPageUrl(frame.url, page) && isOurWindow(event.sender)
}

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
  on(IPC.overlayWheelResize, (s, dir) => {
    const v = WheelDirectionSchema.safeParse(dir)
    if (v.success) pets.handleWheel(s, v.data)
  })
}
