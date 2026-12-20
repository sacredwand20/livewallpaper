import { Menu, Tray, nativeImage, type BrowserWindow, type MenuItemConstructorOptions } from 'electron'
import { PLAY_KINDS, PLAY_LABELS, type PlayKind } from '@mypet/desktop-overlay'
import {
  APP_CONFIG,
  BEHAVIOR_LABELS,
  PET_SCALE_DEFAULT,
  type AppPage,
  type Behavior,
  type CareAction,
  type NavTarget,
  type PetBehaviorSettings,
  type PetMovement,
  type Settings,
} from '@mypet/shared-types'

/** What the pet's menu needs to know about one pet. */
export interface PetMenuInfo {
  name: string
  builtin: boolean
  /** Behaviours it has its own artwork for. */
  abilities: Behavior[]
  movement: PetMovement
  /** It has its own walking animation. */
  walks: boolean
  /** It can move when asked (its own walking animation, or gliding is allowed). */
  canWalk: boolean
  settings: PetBehaviorSettings
  current: Behavior | null
  scale: number
  opacity: number
  displayKey: string | null
}

export interface DesktopPetEntry {
  id: string
  name: string
  hidden: boolean
}

/** Everything the tray and the pets' right-click menus can do. */
export interface MenuActions {
  settings(): Settings
  desktopPets(): DesktopPetEntry[]
  petInfo(petId: string): PetMenuInfo | null
  displays(): { key: string; label: string }[]
  /** The toy that's out, if any. */
  toy(): PlayKind | null
  /** Why toys can't come out now (pets paused, focus time...), or null. */
  toyBlocked(): string | null
  startToy(petId: string, kind: PlayKind): void
  stopToy(): void
  openApp(to?: AppPage | NavTarget): void
  setPetsVisible(visible: boolean): void
  setClickThrough(on: boolean): void
  setAlwaysOnTop(on: boolean): void
  resizePet(petId: string, direction: 1 | -1 | 0): void
  setPetOpacity(petId: string, opacity: number): void
  moveToDisplay(petId: string, displayKey: string): void
  resetPetPosition(petId: string): void
  bringPetsBack(): void
  paused(): boolean
  setPaused(on: boolean): void
  doBehavior(petId: string, behavior: Behavior): void
  wakePet(petId: string): void
  updatePetBehavior(petId: string, patch: Partial<PetBehaviorSettings>): void
  setPetHidden(petId: string, hidden: boolean): void
  removePet(petId: string): void
  /** Live wallpaper: null where it isn't available (not Windows, or no helper). */
  wallpaperOn(): boolean | null
  setWallpaperOn(on: boolean): void
  /** The focus timer is running (a session or a break). */
  /** Feed, water, play with or pet a pet (it reacts with its own artwork, or hearts). */
  careFor(petId: string, action: CareAction): void
  /** The pet says something in a speech bubble. */
  talk(petId: string): void
  focusTimerRunning(): boolean
  setFocusTimer(on: boolean): void
  quit(): void
}

/** Behaviours offered under "Do something" (reactions and walking are handled separately). */
const NOT_OFFERED: ReadonlySet<Behavior> = new Set<Behavior>(['idle', 'walk', 'run', 'wake', 'petted', 'held'])
const OPACITIES = [1, 0.85, 0.7, 0.5]

function sharedItems(a: MenuActions): MenuItemConstructorOptions[] {
  const s = a.settings()
  return [
    {
      label: 'Let clicks pass through pets',
      type: 'checkbox',
      checked: s.display.interaction === 'click-through',
      click: (item) => a.setClickThrough(item.checked),
    },
    {
      label: 'Keep pets on top of windows',
      type: 'checkbox',
      checked: s.display.alwaysOnTop,
      click: (item) => a.setAlwaysOnTop(item.checked),
    },
  ]
}

export function buildTrayMenu(a: MenuActions, shortcutLabel: string | null): Menu {
  const s = a.settings()
  const pets = a.desktopPets()
  const only = pets.length === 1 ? pets[0] : undefined
  const items: MenuItemConstructorOptions[] = [
    { label: `Open ${APP_CONFIG.appName}`, click: () => a.openApp() },
    { type: 'separator' },
    pets.length
      ? {
          label: only ? `Show ${only.name} on desktop` : 'Show pets on desktop',
          type: 'checkbox',
          checked: s.display.petVisible,
          click: (item) => a.setPetsVisible(item.checked),
        }
      : { label: 'No pet on the desktop yet', enabled: false },
  ]
  if (pets.length > 1) {
    items.push({
      label: 'Pets on desktop',
      enabled: s.display.petVisible,
      submenu: pets.map((p) => ({ label: p.name, type: 'checkbox', checked: !p.hidden, click: (item) => a.setPetHidden(p.id, !item.checked) })),
    })
  }
  items.push(
    { label: 'Pause pets', type: 'checkbox', checked: a.paused(), enabled: pets.length > 0, click: (item) => a.setPaused(item.checked) },
    ...sharedItems(a),
    {
      label: pets.length > 1 ? 'Bring pets back to the screen' : 'Bring pet back to the screen',
      enabled: pets.length > 0,
      ...(shortcutLabel ? { sublabel: shortcutLabel } : {}),
      click: () => a.bringPetsBack(),
    },
    ...(a.toy() ? [{ label: `Put the ${PLAY_LABELS[a.toy()!].toLowerCase()} away`, click: () => a.stopToy() }] : []),
    { type: 'separator' },
    ...wallpaperItems(a),
    a.focusTimerRunning()
      ? { label: 'Stop the focus timer', click: () => a.setFocusTimer(false) }
      : { label: 'Start a focus session', click: () => a.setFocusTimer(true) },
    { label: 'Reminders and tasks…', click: () => a.openApp('activities') },
    { type: 'separator' },
    { label: 'Settings', click: () => a.openApp('settings') },
    { label: 'Help', click: () => a.openApp('help') },
    { type: 'separator' },
    { label: `Quit ${APP_CONFIG.appName}`, click: () => a.quit() },
  )
  return Menu.buildFromTemplate(items)
}

function wallpaperItems(a: MenuActions): MenuItemConstructorOptions[] {
  const on = a.wallpaperOn()
  const items: MenuItemConstructorOptions[] = []
  if (on !== null) items.push({ label: 'Live wallpaper', type: 'checkbox', checked: on, click: (item) => a.setWallpaperOn(item.checked) })
  items.push({ label: 'Change wallpaper…', click: () => a.openApp('wallpapers') })
  return items
}

/** The menu items for one pet (exported for tests). */
export function petMenuTemplate(a: MenuActions, petId: string, info: PetMenuInfo): MenuItemConstructorOptions[] {
  const tricks = info.abilities.filter((b) => !NOT_OFFERED.has(b))
  const doSomething: MenuItemConstructorOptions[] = tricks.map((b) => ({ label: BEHAVIOR_LABELS[b], click: () => a.doBehavior(petId, b) }))
  if (info.canWalk) {
    if (doSomething.length) doSomething.push({ type: 'separator' })
    doSomething.push({ label: info.walks ? 'Walk somewhere' : 'Glide somewhere', click: () => a.doBehavior(petId, 'walk') })
    if (info.walks && info.abilities.includes('run')) doSomething.push({ label: 'Run somewhere', click: () => a.doBehavior(petId, 'run') })
  }
  if (!doSomething.length) doSomething.push({ label: info.builtin ? 'Sample pets only sit still' : `${info.name} has no other poses or animations yet`, enabled: false })
  if (!info.builtin) {
    doSomething.push({ type: 'separator' }, { label: 'Teach new things in the Animation Studio…', click: () => a.openApp({ page: 'studio', petId }) })
  }

  const asleep = info.current === 'sleep' || info.current === 'lie'
  const displays = a.displays()
  const items: MenuItemConstructorOptions[] = [
    { label: info.name, enabled: false },
    { type: 'separator' },
    ...(asleep ? [{ label: `Wake ${info.name} up`, click: () => a.wakePet(petId) }] : []),
    { label: `Pet ${info.name}`, click: () => a.careFor(petId, 'pet') },
    { label: 'Feed', click: () => a.careFor(petId, 'feed') },
    { label: 'Give water', click: () => a.careFor(petId, 'water') },
    { label: 'Play', click: () => a.careFor(petId, 'play') },
    { label: 'Talk', click: () => a.talk(petId) },
    { label: 'Do a trick', submenu: doSomething },
    { label: 'Play with a toy', submenu: toyItems(a, petId, info) },
    {
      label: 'Stay in one place',
      type: 'checkbox',
      checked: !info.settings.roam,
      enabled: info.canWalk || !info.settings.roam,
      click: (item) => a.updatePetBehavior(petId, { roam: !item.checked }),
    },
    {
      label: 'Follow my mouse',
      type: 'checkbox',
      checked: info.settings.followMouse,
      enabled: info.movement !== 'stays',
      click: (item) => a.updatePetBehavior(petId, { followMouse: item.checked }),
    },
    { type: 'separator' },
    {
      label: 'Size',
      submenu: [
        { label: 'Make bigger', accelerator: 'Ctrl+Scroll Up', registerAccelerator: false, click: () => a.resizePet(petId, 1) },
        { label: 'Make smaller', accelerator: 'Ctrl+Scroll Down', registerAccelerator: false, click: () => a.resizePet(petId, -1) },
        { label: 'Normal size', enabled: Math.abs(info.scale - PET_SCALE_DEFAULT) > 0.001, click: () => a.resizePet(petId, 0) },
      ],
    },
    {
      label: 'See-through',
      submenu: OPACITIES.map((o) => ({
        label: o === 1 ? 'Solid' : `${Math.round(o * 100)}%`,
        type: 'radio',
        checked: Math.abs(info.opacity - o) < 0.01,
        click: () => a.setPetOpacity(petId, o),
      })),
    },
    ...(displays.length > 1
      ? [
          {
            label: 'Move to display',
            submenu: displays.map((d): MenuItemConstructorOptions => ({ label: d.label, type: 'radio', checked: d.key === info.displayKey, click: () => a.moveToDisplay(petId, d.key) })),
          },
        ]
      : []),
    { label: 'Move back to the default spot', click: () => a.resetPetPosition(petId) },
    { type: 'separator' },
    ...sharedItems(a),
    { type: 'separator' },
    { label: `Hide ${info.name} for now`, click: () => a.setPetHidden(petId, true) },
    { label: `Take ${info.name} off the desktop`, click: () => a.removePet(petId) },
    ...(a.desktopPets().length > 1 ? [{ label: 'Hide all pets', click: () => a.setPetsVisible(false) }] : []),
    { type: 'separator' },
    { label: info.builtin ? `About ${info.name}…` : `Edit ${info.name}…`, click: () => a.openApp({ page: 'pet', petId }) },
    { label: `Open ${APP_CONFIG.appName}`, click: () => a.openApp() },
    { label: 'Settings', click: () => a.openApp('settings') },
    { label: `Quit ${APP_CONFIG.appName}`, click: () => a.quit() },
  ]
  return items
}

/** Toys: one at a time, put away from here or the tray. Pets that can't move only watch. */
function toyItems(a: MenuActions, petId: string, info: PetMenuInfo): MenuItemConstructorOptions[] {
  const out = a.toy()
  const blocked = a.toyBlocked()
  const items: MenuItemConstructorOptions[] = []
  if (blocked) items.push({ label: `${blocked}: toys are put away`, enabled: false }, { type: 'separator' })
  else if (!info.canWalk || !info.settings.roam)
    items.push({ label: info.settings.roam ? `${info.name} has no walking animation, so it watches` : `${info.name} stays in one place and watches`, enabled: false }, { type: 'separator' })
  for (const kind of PLAY_KINDS) {
    items.push({
      label: PLAY_LABELS[kind],
      type: 'checkbox',
      checked: out === kind,
      enabled: !blocked,
      click: (item) => (item.checked ? a.startToy(petId, kind) : a.stopToy()),
    })
  }
  items.push({ type: 'separator' }, { label: 'Put the toy away', enabled: !!out, click: () => a.stopToy() })
  return items
}

export function popupPetMenu(a: MenuActions, petId: string, win: BrowserWindow): void {
  const info = a.petInfo(petId)
  if (!info) return
  Menu.buildFromTemplate(petMenuTemplate(a, petId, info)).popup({ window: win })
}

export function createTray(iconPath: string, onClick: () => void): Tray {
  const image = nativeImage.createFromPath(iconPath)
  const tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image)
  tray.setToolTip(APP_CONFIG.appName)
  tray.on('click', onClick)
  return tray
}
