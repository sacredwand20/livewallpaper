import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  SPEECH_MAX_SECONDS,
  SPEECH_MODELS,
  SPEECH_MODEL_INFO,
  SPEECH_SAMPLE_RATE,
  type SpeechModel,
  type SpeechResult,
  type SpeechSettings,
  type SpeechStatus,
} from '@mypet/shared-types'

export type FetchFn = typeof fetch

export interface SpeechWorker {
  run<T>(op: string, params: Record<string, unknown>): { id: string; promise: Promise<T> }
}

export interface SpeechDeps {
  /** `<data>/speech`: models/ and a tmp/ folder for the one recording being transcribed. */
  dir: string
  worker: SpeechWorker
  settings: () => SpeechSettings
  changed: (status: SpeechStatus) => void
  log: { info(m: string, d?: unknown): void; warn(m: string, d?: unknown): void }
  fetchFn?: FetchFn
}

/** No model is anywhere near this; a bigger answer is refused while downloading. */
const MAX_MODEL_BYTES = 200 * 1024 * 1024
const MAX_SAMPLES = SPEECH_SAMPLE_RATE * SPEECH_MAX_SECONDS + SPEECH_SAMPLE_RATE // a second of slack

export class SpeechError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SpeechError'
  }
}

/** 16-bit PCM WAV of mono samples in [-1, 1]. */
export function wavBytes(samples: Float32Array, rate = SPEECH_SAMPLE_RATE): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + samples.length * 2, 4)
  buf.write('WAVEfmt ', 8, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]!
    const s = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2)
  }
  return buf
}

/**
 * Optional offline voice input. Downloads a whisper.cpp model only when asked (from its pinned
 * address, checked against the published SHA-1, never run before the check passes), and turns one
 * push-to-talk recording at a time into text with the local worker. Recordings are written to a
 * temporary file for the worker and deleted straight after; nothing is sent anywhere.
 */
export class SpeechService {
  private download: { model: SpeechModel; abort: AbortController; received: number; total: number | null; state: 'downloading' | 'checking' } | null = null
  private error: string | null = null
  private engine: boolean | null = null
  private busy = false
  private readonly models: string
  private readonly tmp: string

  constructor(private readonly d: SpeechDeps) {
    this.models = join(d.dir, 'models')
    this.tmp = join(d.dir, 'tmp')
    mkdirSync(this.models, { recursive: true })
    // Leftovers from a crash: unfinished downloads and recordings.
    rmSync(this.tmp, { recursive: true, force: true })
    for (const f of readdirSync(this.models)) if (f.endsWith('.part')) rmSync(join(this.models, f), { force: true })
  }

  modelPath(model: SpeechModel): string {
    return join(this.models, SPEECH_MODEL_INFO[model].file)
  }

  installed(model: SpeechModel): boolean {
    const p = this.modelPath(model)
    return existsSync(p) && statSync(p).size > 1_000_000
  }

  status(): SpeechStatus {
    const installed = Object.fromEntries(SPEECH_MODELS.map((m) => [m, this.installed(m)])) as Record<SpeechModel, boolean>
    const dl = this.download
    return {
      installed,
      download: dl ? { model: dl.model, receivedBytes: dl.received, totalBytes: dl.total, state: dl.state } : null,
      error: this.error,
      engine: this.engine,
    }
  }

  private emit(): void {
    this.d.changed(this.status())
  }

  /** Download a model. Only one at a time; the status is sent as it goes. */
  async downloadModel(model: SpeechModel): Promise<SpeechStatus> {
    if (!SPEECH_MODELS.includes(model)) throw new SpeechError('Unknown speech model.')
    if (this.download) throw new SpeechError('A speech model is already downloading.')
    if (this.installed(model)) return this.status()
    const info = SPEECH_MODEL_INFO[model]
    const abort = new AbortController()
    this.download = { model, abort, received: 0, total: null, state: 'downloading' }
    this.error = null
    this.emit()
    const part = join(this.models, `${info.file}.${randomUUID()}.part`)
    try {
      const res = await (this.d.fetchFn ?? fetch)(info.url, { signal: abort.signal, redirect: 'follow' })
      if (!res.ok || !res.body) throw new SpeechError(`The download didn't start (the server answered ${res.status}). Try again later.`)
      const total = Number(res.headers.get('content-length')) || null
      if (total && total > MAX_MODEL_BYTES) throw new SpeechError('The download is larger than expected, so it was stopped.')
      this.download.total = total
      const hash = createHash('sha1')
      const out = createWriteStream(part)
      let lastEmit = 0
      try {
        const reader = res.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          this.download.received += value.byteLength
          if (this.download.received > MAX_MODEL_BYTES) throw new SpeechError('The download is larger than expected, so it was stopped.')
          hash.update(value)
          if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()))
          if (Date.now() - lastEmit > 250) {
            lastEmit = Date.now()
            this.emit()
          }
        }
      } finally {
        await new Promise<void>((r) => out.end(() => r()))
      }
      this.download.state = 'checking'
      this.emit()
      const sha1 = hash.digest('hex')
      if (sha1 !== info.sha1) {
        this.d.log.warn('Speech model failed its check', { model, sha1 })
        throw new SpeechError("The downloaded model didn't match its published checksum, so it wasn't used. Try again later.")
      }
      renameSync(part, this.modelPath(model))
      this.d.log.info('Speech model installed', { model, bytes: this.download.received })
    } catch (err) {
      rmSync(part, { force: true })
      if (abort.signal.aborted) this.error = null
      else this.error = err instanceof SpeechError ? err.message : "The speech model couldn't be downloaded. Check your internet connection and try again."
      if (!abort.signal.aborted) this.d.log.warn('Speech model download failed', { model, err: String(err) })
    } finally {
      this.download = null
      this.emit()
    }
    return this.status()
  }

  cancelDownload(): SpeechStatus {
    this.download?.abort.abort()
    return this.status()
  }

  removeModel(model: SpeechModel): SpeechStatus {
    if (!SPEECH_MODELS.includes(model)) throw new SpeechError('Unknown speech model.')
    rmSync(this.modelPath(model), { force: true })
    this.emit()
    return this.status()
  }

  /** Ready for the microphone button: turned on and its model is here. */
  ready(): boolean {
    const s = this.d.settings()
    return s.enabled && this.installed(s.model)
  }

  async transcribe(samples: unknown): Promise<SpeechResult> {
    if (!(samples instanceof Float32Array)) throw new SpeechError('The recording could not be read.')
    if (samples.length > MAX_SAMPLES) throw new SpeechError(`Recordings can be up to ${SPEECH_MAX_SECONDS} seconds.`)
    const s = this.d.settings()
    if (!s.enabled) throw new SpeechError('Voice input is turned off.')
    if (!this.installed(s.model)) throw new SpeechError('Download the speech model first (Settings → Voice input).')
    if (this.busy) throw new SpeechError('Still working on the last recording.')
    this.busy = true
    mkdirSync(this.tmp, { recursive: true })
    const file = join(this.tmp, `${randomUUID()}.wav`)
    try {
      writeFileSync(file, wavBytes(samples))
      const out = await this.d.worker.run<{ text: string; seconds: number }>('transcribe', { model: this.modelPath(s.model), input: file, language: s.language }).promise
      this.engine = true
      return { text: typeof out.text === 'string' ? out.text.trim().slice(0, 2000) : '', seconds: Number(out.seconds) || 0 }
    } catch (err) {
      if ((err as { code?: string }).code === 'speech_unavailable') this.engine = false
      throw err
    } finally {
      this.busy = false
      rmSync(file, { force: true })
    }
  }

  dispose(): void {
    this.download?.abort.abort()
    rmSync(this.tmp, { recursive: true, force: true })
  }
}
