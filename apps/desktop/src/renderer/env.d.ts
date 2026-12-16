import type { MyPetApi, PetHostApi, WallpaperHostApi } from '@mypet/shared-types'

declare global {
  interface Window {
    /** Main app window bridge (preload/app.ts). */
    mypet: MyPetApi
    /** Pet window bridge (preload/pet.ts). */
    petHost: PetHostApi
    /** Live wallpaper bridge (preload/wallpaper.ts). */
    wallpaperHost: WallpaperHostApi
  }
}

export {}
