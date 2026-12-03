import type { MyPetApi, PetHostApi } from '@mypet/shared-types'

declare global {
  interface Window {
    /** Main app window bridge (preload/app.ts). */
    mypet: MyPetApi
    /** Pet window bridge (preload/pet.ts). */
    petHost: PetHostApi
  }
}

export {}
