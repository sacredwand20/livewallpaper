import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Client for the Windows desktop helper (native/desktop-helper). It is started on first use,
 * answers one JSON line per command, and is stopped when the app quits. Everything else in the
 * app works without it; the features that need it report themselves as unavailable.
 */

export type HelperReply = { ok: true; [key: string]: unknown } | { ok: false; error: string }
export type HelperEvent = { event: string; [key: string]: unknown }

export function helperPath(isPackaged: boolean, resourcesPath: string, appPath: string): string {
  return isPackaged ? join(resourcesPath, 'helper', 'mypet-desktop-helper.exe') : join(appPath, 'build', 'generated', 'helper', 'mypet-desktop-helper.exe')
}

/** Split a stream of text into complete lines (exported for tests). */
export class LineSplitter {
  private buf = ''
  push(chunk: string): string[] {
    this.buf += chunk
    const parts = this.buf.split(/\r?\n/)
    this.buf = parts.pop() ?? ''
    // A runaway line without newlines must not grow without limit.
    if (this.buf.length > 1_000_000) this.buf = ''
    return parts.filter((l) => l.trim().length > 0)
  }
}

/** Commands are space-separated words; refuse anything that could smuggle another argument or line. */
export function encodeCommand(id: number, cmd: string, args: readonly (string | number)[]): string {
  const words = [String(id), cmd, ...args.map(String)]
  for (const w of words) if (!/^[A-Za-z0-9+/=._-]+$/.test(w)) throw new Error(`Invalid helper argument: ${w}`)
  return `${words.join(' ')}\n`
}

export class DesktopHelper {
  private proc: ChildProcessWithoutNullStreams | null = null
  private nextId = 1
  private readonly pending = new Map<string, { resolve: (r: HelperReply) => void; timer: NodeJS.Timeout }>()
  private readonly listeners = new Set<(e: HelperEvent) => void>()
  private stopped = false

  constructor(
    private readonly exe: string,
    private readonly log: { warn: (msg: string, meta?: unknown) => void },
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** The helper exists on this computer (Windows, built and bundled). */
  get available(): boolean {
    return this.platform === 'win32' && existsSync(this.exe)
  }

  onEvent(cb: (e: HelperEvent) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private start(): ChildProcessWithoutNullStreams {
    if (this.proc && this.proc.exitCode === null) return this.proc
    const proc = spawn(this.exe, [String(process.pid)], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const lines = new LineSplitter()
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', (chunk: string) => {
      for (const line of lines.push(chunk)) this.onLine(line)
    })
    let stderr = ''
    proc.stderr.setEncoding('utf8')
    proc.stderr.on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-2000)))
    proc.on('error', (err) => this.log.warn('Desktop helper failed to start', err))
    proc.on('exit', (code) => {
      if (this.proc === proc) this.proc = null
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer)
        p.resolve({ ok: false, error: 'The desktop helper stopped.' })
        this.pending.delete(id)
      }
      if (!this.stopped && code !== 0) this.log.warn('Desktop helper exited', { code, stderr: stderr.trim() || undefined })
    })
    this.proc = proc
    return proc
  }

  private onLine(line: string): void {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }
    if (typeof msg.event === 'string') {
      for (const cb of this.listeners) cb(msg as HelperEvent)
      return
    }
    const id = String(msg.id ?? '')
    const p = this.pending.get(id)
    if (!p) return
    clearTimeout(p.timer)
    this.pending.delete(id)
    p.resolve(msg.ok === true ? (msg as HelperReply) : { ok: false, error: typeof msg.error === 'string' ? msg.error : 'Desktop helper error' })
  }

  /** Send a command; never throws, the reply says whether it worked. */
  request(cmd: string, ...args: (string | number)[]): Promise<HelperReply> {
    if (!this.available) return Promise.resolve({ ok: false, error: 'This needs Windows and the desktop helper.' })
    const id = this.nextId++
    let line: string
    try {
      line = encodeCommand(id, cmd, args)
    } catch (err) {
      return Promise.resolve({ ok: false, error: (err as Error).message })
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(String(id))
        resolve({ ok: false, error: 'The desktop helper did not answer.' })
      }, 5000)
      this.pending.set(String(id), { resolve, timer })
      try {
        this.start().stdin.write(line)
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(String(id))
        resolve({ ok: false, error: (err as Error).message })
      }
    })
  }

  stop(): void {
    this.stopped = true
    const proc = this.proc
    this.proc = null
    if (!proc) return
    try {
      proc.stdin.end()
    } catch {
      // already closed
    }
    // It exits by itself when its input closes; make sure it does.
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill()
    }, 1500).unref()
  }
}

/** Electron's native window handle (a Buffer holding the HWND) as a decimal string. */
export function hwndOf(handle: Buffer): string {
  return handle.length >= 8 ? handle.readBigUInt64LE(0).toString() : String(handle.readUInt32LE(0))
}
