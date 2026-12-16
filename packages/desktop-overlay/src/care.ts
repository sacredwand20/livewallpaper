import type { CareAction, CareMode, CareStats, Mood, Need, Personality } from '@mypet/shared-types'

export const FULL_STATS: Readonly<CareStats> = Object.freeze({ happiness: 85, energy: 85, fullness: 85, hydration: 85, affection: 85 })

/** Lowest value a need can reach in each mode. */
export const CARE_FLOOR: Record<Exclude<CareMode, 'off'>, number> = { companion: 40, care: 10 }

/** Points lost per hour of the app running (not while it's closed). */
const DECAY_PER_HOUR: CareStats = { happiness: 3, energy: 5, fullness: 8, hydration: 10, affection: 4 }

const ACTION_EFFECTS: Record<CareAction, Partial<CareStats>> = {
  feed: { fullness: 35, happiness: 5 },
  water: { hydration: 40, happiness: 3 },
  play: { happiness: 15, affection: 5, energy: -8 },
  pet: { affection: 12, happiness: 6 },
}

const clamp = (v: number, floor: number): number => Math.min(100, Math.max(floor, v))

/**
 * Needs after `minutes` of the app running. Sleeping (or you being away while it naps) restores
 * energy instead of using it. At most an hour is counted at once, so a long sleep of the computer
 * doesn't drain anything.
 */
export function decay(stats: CareStats, minutes: number, mode: Exclude<CareMode, 'off'>, sleeping = false): CareStats {
  const h = Math.min(Math.max(minutes, 0), 60) / 60
  const floor = CARE_FLOOR[mode]
  const out = { ...stats }
  for (const [need, rate] of Object.entries(DECAY_PER_HOUR) as [Need, number][]) {
    const change = need === 'energy' && sleeping ? 30 * h : -rate * h
    out[need] = clamp(stats[need] + change, floor)
  }
  return out
}

export function applyCare(stats: CareStats, action: CareAction, mode: Exclude<CareMode, 'off'>): CareStats {
  const out = { ...stats }
  for (const [need, delta] of Object.entries(ACTION_EFFECTS[action]) as [Need, number][]) out[need] = clamp(stats[need] + delta, CARE_FLOOR[mode])
  return out
}

/** Any of a pet's needs back within the mode's range (e.g. after switching from Care to Companion). */
export function withFloor(stats: CareStats, mode: Exclude<CareMode, 'off'>): CareStats {
  const out = { ...stats }
  for (const k of Object.keys(out) as Need[]) out[k] = clamp(out[k], CARE_FLOOR[mode])
  return out
}

export function moodOf(stats: CareStats): Mood {
  const avg = (stats.happiness * 2 + stats.energy + stats.fullness + stats.hydration + stats.affection) / 6
  const lowest = Math.min(stats.fullness, stats.hydration, stats.energy)
  if (avg >= 75 && lowest >= 50) return 'great'
  if (avg >= 55) return 'good'
  if (avg >= 35) return 'okay'
  return 'low'
}

/** In Care mode, the need the pet asks about (the lowest one below 30), if any. */
export function neededNow(stats: CareStats): 'fullness' | 'hydration' | 'energy' | 'affection' | null {
  const order = ['hydration', 'fullness', 'affection', 'energy'] as const
  let best: (typeof order)[number] | null = null
  for (const n of order) if (stats[n] < 30 && (best === null || stats[n] < stats[best])) best = n
  return best
}

export const ASK_LINES: Record<'fullness' | 'hydration' | 'energy' | 'affection', string> = {
  fullness: "I'm getting a bit hungry. Feed me when you have a moment?",
  hydration: "I'm thirsty. Some water would be nice.",
  energy: "I'm sleepy. I might take a nap soon.",
  affection: 'Could I have a little attention?',
}

const TALK: Record<Mood, string[]> = {
  great: ["I'm having a lovely day!", 'Everything is just right.', 'I feel great. Thanks for looking after me!'],
  good: ["Hi! I'm doing well.", "It's nice keeping you company.", 'All good here.'],
  okay: ["I'm okay. A snack wouldn't hurt.", 'A bit of attention would cheer me up.', "I'm alright."],
  low: ["I'm a little tired and hungry. Nothing a snack and a nap won't fix.", 'Could we have a little break together?'],
}

const PERSONALITY_TALK: Partial<Record<Personality, string[]>> = {
  playful: ['Want to play? Pick "Play" from my menu!', "Let's do something fun!"],
  sleepy: ['*yawn* Is it nap time yet?', 'A nap sounds perfect right now.'],
  curious: ["What are you working on? It looks interesting.", "I wonder what's over there..."],
  affectionate: ["I'm happy you're here.", 'You can stroke me with the mouse, you know.'],
  calm: ['Take a deep breath. All is well.', "I'll just sit here quietly with you."],
  independent: ["I'm fine on my own, but I don't mind the company.", "I'll be over here if you need me."],
}

/**
 * Something for the pet to say when you choose "Talk" (without AI chat). These are fixed phrases
 * picked by its mood and personality; they are not generated.
 */
export function talkLine(mood: Mood | null, personality: Personality, rng: () => number = Math.random): string {
  const pool = [...TALK[mood ?? 'good'], ...(PERSONALITY_TALK[personality] ?? [])]
  return pool[Math.floor(rng() * pool.length)] ?? 'Hi!'
}
