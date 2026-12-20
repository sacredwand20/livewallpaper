import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SPEECH_SETTINGS, SPEECH_MODEL_INFO, type SpeechSettings } from '@mypet/shared-types'
import { SpeechService, wavBytes, type FetchFn } from './speech-service'

vi.mock('electron', () => ({ app: {}, shell: {} }))

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-speech-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const log = { info: () => {}, warn: () => {} }

function body(bytes: Buffer, total = bytes.length): Response {
  return new Response(new Blob([new Uint8Array(bytes)]).stream(), { status: 200, headers: { 'content-length': String(total) } })
}

function service(fetchFn: FetchFn, settings: Partial<SpeechSettings> = {}, run = vi.fn()) {
  const changed = vi.fn()
  const s = new SpeechService({
    dir,
    worker: { run },
    settings: () => ({ ...DEFAULT_SPEECH_SETTINGS, ...settings }),
    changed,
    log,
    fetchFn,
  })
  return { s, changed, run }
}

describe('speech model download', () => {
  it('keeps a model only when it matches the published SHA-1, from the pinned address', async () => {
    const good = Buffer.alloc(1_200_000, 7)
    const sha1 = createHash('sha1').update(good).digest('hex')
    const info = SPEECH_MODEL_INFO.tiny
    const orig = info.sha1
    ;(info as { sha1: string }).sha1 = sha1
    try {
      const urls: string[] = []
      const { s, changed } = service(async (url) => (urls.push(String(url)), body(good)))
      const st = await s.downloadModel('tiny')
      expect(urls).toEqual([info.url])
      expect(st.installed.tiny).toBe(true)
      expect(st.error).toBeNull()
      expect(readFileSync(s.modelPath('tiny')).equals(good)).toBe(true)
      expect(changed).toHaveBeenCalled()
      expect(readdirSync(join(dir, 'models')).filter((f) => f.endsWith('.part'))).toEqual([])
    } finally {
      ;(info as { sha1: string }).sha1 = orig
    }
  })

  it('throws away a download that does not match, is too big, or fails', async () => {
    const { s } = service(async () => body(Buffer.alloc(1_100_000, 1)))
    let st = await s.downloadModel('tiny')
    expect(st.installed.tiny).toBe(false)
    expect(st.error).toMatch(/checksum/)
    expect(existsSync(s.modelPath('tiny'))).toBe(false)

    const big = service(async () => body(Buffer.alloc(10), 500 * 1024 * 1024)).s
    st = await big.downloadModel('base')
    expect(st.error).toMatch(/larger than expected/)

    const down = service(async () => new Response('nope', { status: 503 })).s
    st = await down.downloadModel('tiny')
    expect(st.error).toMatch(/503/)
    expect(readdirSync(join(dir, 'models'))).toEqual([])
  })

  it('can be cancelled, and removes leftovers on start', async () => {
    mkdirSync(join(dir, 'models'), { recursive: true })
    writeFileSync(join(dir, 'models', 'ggml-tiny.bin.x.part'), 'half')
    mkdirSync(join(dir, 'tmp'), { recursive: true })
    writeFileSync(join(dir, 'tmp', 'old.wav'), 'old recording')
    let s!: SpeechService
    s = service(async (_url, init) => {
      setTimeout(() => s.cancelDownload(), 5)
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    }).s
    expect(existsSync(join(dir, 'tmp'))).toBe(false)
    expect(readdirSync(join(dir, 'models'))).toEqual([])
    const st = await s.downloadModel('tiny')
    expect(st.download).toBeNull()
    expect(st.error).toBeNull()
    expect(st.installed.tiny).toBe(false)
  })
})

describe('transcribing a recording', () => {
  const install = (s: SpeechService): void => writeFileSync(s.modelPath('tiny'), Buffer.alloc(1_100_000))

  it('only when turned on with a model, and only Float32 samples up to the limit', async () => {
    const run = vi.fn(() => ({ id: 'j', promise: Promise.resolve({ text: ' hello there ', seconds: 1 }) }))
    const off = service(async () => body(Buffer.alloc(0)), { enabled: false }, run).s
    install(off)
    await expect(off.transcribe(new Float32Array(16000))).rejects.toThrow(/turned off/)

    const { s } = service(async () => body(Buffer.alloc(0)), { enabled: true }, run)
    expect(s.ready()).toBe(true)
    await expect(s.transcribe([0, 0, 0])).rejects.toThrow(/couldn|could not/)
    await expect(s.transcribe(new Float32Array(16000 * 40))).rejects.toThrow(/up to 30 seconds/)

    let seen: string | null = null
    run.mockImplementation(((_op: string, params: Record<string, unknown>) => {
      seen = String(params.input)
      expect(existsSync(seen)).toBe(true)
      return { id: 'j', promise: Promise.resolve({ text: ' hello there ', seconds: 1 }) }
    }) as never)
    const r = await s.transcribe(new Float32Array(16000))
    expect(r.text).toBe('hello there')
    expect(run).toHaveBeenLastCalledWith('transcribe', expect.objectContaining({ model: s.modelPath('tiny'), language: 'auto' }))
    // The recording is deleted straight after.
    expect(seen && existsSync(seen)).toBe(false)
  })

  it('needs the model to be downloaded', async () => {
    const { s } = service(async () => body(Buffer.alloc(0)), { enabled: true })
    expect(s.ready()).toBe(false)
    await expect(s.transcribe(new Float32Array(10))).rejects.toThrow(/Download the speech model/)
  })
})

it('writes 16 kHz mono 16-bit WAV', () => {
  const w = wavBytes(new Float32Array([0, 1, -1, 2, Number.NaN]))
  expect(w.toString('ascii', 0, 4)).toBe('RIFF')
  expect(w.readUInt16LE(22)).toBe(1)
  expect(w.readUInt32LE(24)).toBe(16000)
  expect(w.readUInt32LE(40)).toBe(10)
  expect([w.readInt16LE(44), w.readInt16LE(46), w.readInt16LE(48), w.readInt16LE(50), w.readInt16LE(52)]).toEqual([0, 32767, -32767, 32767, 0])
})
