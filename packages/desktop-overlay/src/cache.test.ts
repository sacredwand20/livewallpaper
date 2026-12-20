import { describe, expect, it } from 'vitest'
import { pickEvictions } from './cache'

const MB = 1024 * 1024

describe('frame cache', () => {
  it('keeps everything while under budget', () => {
    expect(pickEvictions([{ key: 'a', bytes: 10 * MB, lastUsed: 1 }], new Set(), 100 * MB)).toEqual([])
  })

  it('releases the least recently used first, never what is on screen', () => {
    const entries = [
      { key: 'walk', bytes: 120 * MB, lastUsed: 5 },
      { key: 'sleep', bytes: 60 * MB, lastUsed: 1 },
      { key: 'idle', bytes: 30 * MB, lastUsed: 9 },
      { key: 'play', bytes: 50 * MB, lastUsed: 3 },
    ]
    expect(pickEvictions(entries, new Set(['walk']), 200 * MB)).toEqual(['sleep'])
    expect(pickEvictions(entries, new Set(['walk']), 150 * MB)).toEqual(['sleep', 'play'])
    // What is on screen stays even when it alone is over budget.
    expect(pickEvictions(entries, new Set(['walk']), 10 * MB)).toEqual(['sleep', 'play', 'idle'])
  })
})
