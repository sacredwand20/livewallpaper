import { Menu, Tray, nativeImage, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { APP_CONFIG, PET_SCALE_DEFAULT, type AppPage, type Settings } from '@mypet/shared-types'

/** Everything the tray and the pet's right-click menu can do. */
export interface MenuActions {
  settings(): Settings
  activePet(): { id: string; name: string } | null
  scaleOf(petId: string): number
  openApp(page?: AppPage): void
  setPetVisible(visible: boolean): void
  setClickThrough(on: boolean): void
  setAlwaysOnTop(on: boolean): void
  resizePet(petId: string, direction: 1 | -1 | 0): void
  resetPetPosition(petId: string): void
  quit(): void
}

function sharedItems(a: MenuActions): MenuItemConstructorOptions[] {
  const s = a.settings()
  return [
    {
      label: 'Let clicks pass through pet',
      type: 'checkbox',
      checked: s.display.interaction === 'click-through',
      click: (item) => a.setClickThrough(item.checked),
    },
    {
      label: 'Keep pet on top of windows',
      type: 'checkbox',
      checked: s.display.alwaysOnTop,
      click: (item) => a.setAlwaysOnTop(item.checked),
    },
  ]
}

export function buildTrayMenu(a: MenuActions, shortcutLabel: string | null): Menu {
  const s = a.settings()
  const pet = a.activePet()
  const items: MenuItemConstructorOptions[] = [
    { label: `Open ${APP_CONFIG.appName}`, click: () => a.openApp() },
    { type: 'separator' },
    pet
      ? {
          label: `Show ${pet.name} on desktop`,
          type: 'checkbox',
          checked: s.display.petVisible,
          click: (item) => a.setPetVisible(item.checked),
        }
      : { label: 'No pet on the desktop yet', enabled: false },
    ...sharedItems(a),
    {
      label: 'Bring pet back to the screen',
      enabled: !!pet,
      ...(shortcutLabel ? { sublabel: shortcutLabel } : {}),
      click: () => pet && a.resetPetPosition(pet.id),
    },
    { type: 'separator' },
    { label: 'Settings', click: () => a.openApp('settings') },
    { label: 'Help', click: () => a.openApp('help') },
    { type: 'separator' },
    { label: `Quit ${APP_CONFIG.appName}`, click: () => a.quit() },
  ]
  return Menu.buildFromTemplate(items)
}

export function popupPetMenu(a: MenuActions, petId: string, petName: string, win: BrowserWindow): void {
  const scale = a.scaleOf(petId)
  const menu = Menu.buildFromTemplate([
    { label: petName, enabled: false },
    { type: 'separator' },
    { label: 'Make bigger', accelerator: 'Ctrl+Scroll Up', registerAccelerator: false, click: () => a.resizePet(petId, 1) },
    { label: 'Make smaller', accelerator: 'Ctrl+Scroll Down', registerAccelerator: false, click: () => a.resizePet(petId, -1) },
    { label: 'Normal size', enabled: Math.abs(scale - PET_SCALE_DEFAULT) > 0.001, click: () => a.resizePet(petId, 0) },
    { type: 'separator' },
    ...sharedItems(a),
    { label: 'Move back to the default spot', click: () => a.resetPetPosition(petId) },
    { label: 'Hide pet', click: () => a.setPetVisible(false) },
    { type: 'separator' },
    { label: `Open ${APP_CONFIG.appName}`, click: () => a.openApp() },
    { label: 'Settings', click: () => a.openApp('settings') },
    { label: `Quit ${APP_CONFIG.appName}`, click: () => a.quit() },
  ])
  menu.popup({ window: win })
}

export function createTray(iconPath: string, onClick: () => void): Tray {
  const image = nativeImage.createFromPath(iconPath)
  const tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image)
  tray.setToolTip(APP_CONFIG.appName)
  tray.on('click', onClick)
  return tray
}
