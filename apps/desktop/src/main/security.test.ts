import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, shell: {} }))
const { MicrophoneGate, allowsMicrophone } = await import('./security')

describe('microphone gate (push-to-talk only)', () => {
  const app = (url: string): boolean => url === 'file:///app/index.html'
  it('allows only audio, from the app page, just after the button, with voice input ready', () => {
    let now = 1000
    const gate = new MicrophoneGate(() => now)
    const ok = (perm: string, types: string[] | undefined, url = 'file:///app/index.html', ready = true): boolean =>
      allowsMicrophone(perm, types, url, app, gate, () => ready)
    expect(ok('media', ['audio'])).toBe(false) // not armed
    gate.arm(5000)
    expect(ok('media', ['audio'])).toBe(true)
    expect(ok('media', ['video'])).toBe(false)
    expect(ok('media', ['audio', 'video'])).toBe(false)
    expect(ok('media', [])).toBe(false)
    expect(ok('media', undefined)).toBe(false)
    expect(ok('notifications', ['audio'])).toBe(false)
    expect(ok('media', ['audio'], 'file:///pet/index.html')).toBe(false)
    expect(ok('media', ['audio'], 'https://example.com/')).toBe(false)
    expect(ok('media', ['audio'], undefined, false)).toBe(false)
    now += 6000
    expect(ok('media', ['audio'])).toBe(false) // expired
    gate.arm()
    gate.disarm()
    expect(ok('media', ['audio'])).toBe(false)
  })
})
