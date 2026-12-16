import { describe, expect, it } from 'vitest'
import { DesktopHelper, LineSplitter, encodeCommand, helperPath, hwndOf } from './desktop-helper'

describe('desktop helper client', () => {
  it('splits output into complete lines across chunks', () => {
    const s = new LineSplitter()
    expect(s.push('{"a":1}\r\n{"b"')).toEqual(['{"a":1}'])
    expect(s.push(':2}\n\n')).toEqual(['{"b":2}'])
  })

  it('refuses arguments that could add words or lines', () => {
    expect(encodeCommand(3, 'wallpaper-move', [123, -5, 0, 1920, 1080])).toBe('3 wallpaper-move 123 -5 0 1920 1080\n')
    expect(encodeCommand(1, 'set-wallpaper', ['QzpcV2luZG93cw==', '10', '0'])).toBe('1 set-wallpaper QzpcV2luZG93cw== 10 0\n')
    expect(() => encodeCommand(1, 'hello', ['a b'])).toThrow()
    expect(() => encodeCommand(1, 'hello', ['x\n2 set-wallpaper'])).toThrow()
    expect(() => encodeCommand(1, 'hello', [''])).toThrow()
  })

  it('reads a window handle from Electron', () => {
    const b = Buffer.alloc(8)
    b.writeBigUInt64LE(0x1a2b3cn)
    expect(hwndOf(b)).toBe(String(0x1a2b3c))
    const small = Buffer.alloc(4)
    small.writeUInt32LE(77)
    expect(hwndOf(small)).toBe('77')
  })

  it('is unavailable off Windows and says so instead of failing', async () => {
    const h = new DesktopHelper('/nope/mypet-desktop-helper.exe', { warn: () => undefined }, 'linux')
    expect(h.available).toBe(false)
    expect(await h.request('hello')).toEqual({ ok: false, error: 'This needs Windows and the desktop helper.' })
    expect(helperPath(true, 'C:\\App\\resources', '')).toMatch(/helper[\\/]mypet-desktop-helper\.exe$/)
  })
})
