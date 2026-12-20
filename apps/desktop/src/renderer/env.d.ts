import type { BubbleHostApi, MyPetApi, PetHostApi, WallpaperHostApi } from '@mypet/shared-types'

declare global {
  interface Window {
    /** Main app window bridge (preload/app.ts). */
    mypet: MyPetApi
    /** Pet window bridge (preload/pet.ts). */
    petHost: PetHostApi
    /** Live wallpaper bridge (preload/wallpaper.ts). */
    wallpaperHost: WallpaperHostApi
    /** Speech-bubble bridge (preload/bubble.ts). */
    bubbleHost: BubbleHostApi
  }
}

export {}
