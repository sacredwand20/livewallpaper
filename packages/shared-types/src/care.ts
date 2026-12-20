/**
 * Optional pet care. Off: no needs at all. Companion (the default): needs change slowly and never
 * fall below 40%, and the pet never asks. Care: they can fall lower (never below 10%) and the pet
 * asks now and then. In no mode does a pet get ill, run away, die or get "punished".
 */
export const CARE_MODES = ['off', 'companion', 'care'] as const
export type CareMode = (typeof CARE_MODES)[number]

export const NEEDS = ['happiness', 'energy', 'fullness', 'hydration', 'affection'] as const
export type Need = (typeof NEEDS)[number]
export type CareStats = Record<Need, number>

export const NEED_LABELS: Record<Need, string> = {
  happiness: 'Happiness',
  energy: 'Energy',
  fullness: 'Food',
  hydration: 'Water',
  affection: 'Affection',
}

export const CARE_ACTIONS = ['feed', 'water', 'play', 'pet'] as const
export type CareAction = (typeof CARE_ACTIONS)[number]

export type Mood = 'great' | 'good' | 'okay' | 'low'

export interface PetCare {
  petId: string
  stats: CareStats
  mood: Mood
  updatedAt: string
}
