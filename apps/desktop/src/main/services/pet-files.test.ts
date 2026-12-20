import { describe, expect, it } from 'vitest'
import { sniffBytes } from './pet-files'

const b = (...parts: (string | number[])[]): Uint8Array =>
  Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))))

describe('sniffBytes', () => {
  it('recognises photos, videos and animations by their first bytes', () => {
    expect(sniffBytes(b([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ type: 'photo', ext: '.jpg' })
    expect(sniffBytes(b('\x00\x00\x00\x18ftypisom'))).toEqual({ type: 'video', ext: '.mp4' })
    expect(sniffBytes(b('\x00\x00\x00\x18ftypheic'))).toEqual({ type: 'heic', ext: '.heic' })
    expect(sniffBytes(b('GIF89a'))).toEqual({ type: 'animated', ext: '.gif' })
  })

  it('recognises sounds: WAV, OGG, FLAC, MP3 (tagged or not) and M4A', () => {
    expect(sniffBytes(b('RIFF\x24\x00\x00\x00WAVEfmt '))).toEqual({ type: 'sound', ext: '.wav' })
    expect(sniffBytes(b('OggS\x00\x02'))).toEqual({ type: 'sound', ext: '.ogg' })
    expect(sniffBytes(b('fLaC\x00\x00'))).toEqual({ type: 'sound', ext: '.flac' })
    expect(sniffBytes(b('ID3\x04\x00'))).toEqual({ type: 'sound', ext: '.mp3' })
    expect(sniffBytes(b([0xff, 0xfb, 0x90, 0x64]))).toEqual({ type: 'sound', ext: '.mp3' })
    expect(sniffBytes(b('\x00\x00\x00\x20ftypM4A '))).toEqual({ type: 'sound', ext: '.m4a' })
    // A WebP and an AVI are still pictures and videos; random bytes are nothing.
    expect(sniffBytes(b('RIFF\x00\x00\x00\x00WEBPVP8 '))).toEqual({ type: 'photo', ext: '.webp' })
    expect(sniffBytes(b('RIFF\x00\x00\x00\x00AVI LIST'))).toEqual({ type: 'video', ext: '.avi' })
    expect(sniffBytes(b('MZ\x90\x00'))).toBeNull()
  })
})
