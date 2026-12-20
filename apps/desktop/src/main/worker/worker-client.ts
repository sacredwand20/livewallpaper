import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import type { WorkerRuntime } from './runtime'

export interface WorkerLog {
  info(msg: string, data?: unknown): void
  warn(msg: string, data?: unknown): void
  error(msg: string, data?: unknown): void
}

/** An error from the worker, with a message meant for the user. */
export class WorkerJobError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'WorkerJobError'
  }
}

export const isCancelled = (err: unknown): boolean => err instanceof WorkerJobError && err.code === 'cancelled'

export interface RunOptions {
  onProgress?: (progress: number, stage: string) => void
}

interface Job {
  id: string
  op: string
  params: Record<string, unknown>
  opts: RunOptions
  resolve: (value: unknown) => void
  reject: (err: Error) => void
  killTimer?: NodeJS.Timeout
  settled?: boolean
}

export interface WorkerClientOptions {
  /** Data folders the worker may read and write. */
  roots: string[]
  cacheDir: string
  threads?: number
  /** Stop the worker after this long without work, to give its memory back. */
  idleMs?: number
  /** How long a running job may take to notice a cancel before the worker is stopped. */
  cancelGraceMs?: number
  startTimeoutMs?: number
}

const UNAVAILABLE =
  'The background removal engine could not start. Reinstall MyPet Desktop to repair it; your pets are not affected.'

/**
 * Runs the Python processing worker on demand. One job at a time, in order. The worker process
 * starts with the first job and exits after a quiet period, so nothing heavy runs in the
 * background while the user just has pets on the desktop.
 */
export class WorkerClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private ready: Promise<void> | null = null
  private queue: Job[] = []
  private current: Job | null = null
  private idleTimer: NodeJS.Timeout | null = null
  private seq = 0
  private disposed = false
  private stderrTail: string[] = []

  constructor(
    private readonly runtime: WorkerRuntime,
    private readonly opts: WorkerClientOptions,
    private readonly log: WorkerLog,
  ) {}

  get running(): boolean {
    return !!this.child
  }

  get busy(): boolean {
    return !!this.current || this.queue.length > 0
  }

  /** Queue a job. Resolves with its result or rejects with a WorkerJobError. */
  run<T = unknown>(op: string, params: Record<string, unknown>, opts: RunOptions = {}): { id: string; promise: Promise<T> } {
    const id = `j${++this.seq}`
    const promise = new Promise<T>((resolve, reject) => {
      if (this.disposed) return reject(new WorkerJobError('stopped', 'The app is closing.'))
      this.queue.push({ id, op, params, opts, resolve: resolve as (v: unknown) => void, reject })
      this.clearIdle()
      void this.pump()
    })
    return { id, promise }
  }

  /** Cancel a queued or running job. A running job that doesn't stop quickly is killed. */
  cancel(id: string): void {
    const queued = this.queue.findIndex((j) => j.id === id)
    if (queued >= 0) {
      const [job] = this.queue.splice(queued, 1)
      job?.reject(new WorkerJobError('cancelled', 'Processing was cancelled.'))
      return
    }
    const job = this.current
    if (!job || job.id !== id || job.killTimer) return
    this.send({ op: 'cancel', id })
    job.killTimer = setTimeout(() => {
      if (this.current !== job) return
      this.log.warn('Worker did not stop after cancel; stopping it', { op: job.op })
      this.finish(job, new WorkerJobError('cancelled', 'Processing was cancelled.'))
      this.kill()
    }, this.opts.cancelGraceMs ?? 4000)
  }

  dispose(): void {
    this.disposed = true
    this.clearIdle()
    for (const job of this.queue.splice(0)) job.reject(new WorkerJobError('stopped', 'The app is closing.'))
    if (this.current) this.finish(this.current, new WorkerJobError('stopped', 'The app is closing.'))
    this.kill()
  }

  // ---- internals ---------------------------------------------------------------------------

  private async pump(): Promise<void> {
    if (this.current || this.disposed) return
    const job = this.queue.shift()
    if (!job) return this.armIdle()
    this.current = job
    try {
      await this.start()
    } catch (err) {
      this.finish(job, err instanceof WorkerJobError ? err : new WorkerJobError('worker_unavailable', UNAVAILABLE))
      return
    }
    if (this.current !== job) return
    this.send({ id: job.id, op: job.op, params: job.params })
  }

  private finish(job: Job, outcome: Error | { result: unknown }): void {
    if (job.settled) return
    job.settled = true
    if (job.killTimer) clearTimeout(job.killTimer)
    if (this.current === job) this.current = null
    if (outcome instanceof Error) job.reject(outcome)
    else job.resolve(outcome.result)
    queueMicrotask(() => void this.pump())
  }

  private start(): Promise<void> {
    if (this.child && this.ready) return this.ready
    const r = this.runtime
    const args = [...r.args, '--model', r.model, '--cache-dir', this.opts.cacheDir]
    for (const root of this.opts.roots) args.push('--root', root)
    if (this.opts.threads) args.push('--threads', String(this.opts.threads))
    this.stderrTail = []
    let child: ChildProcessWithoutNullStreams
    try {
      child = spawn(r.command, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: workerEnv(process.env),
      })
    } catch (err) {
      this.log.error('Could not start the processing worker', { err: String(err) })
      return Promise.reject(new WorkerJobError('worker_unavailable', UNAVAILABLE))
    }
    this.child = child
    this.ready = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new WorkerJobError('worker_unavailable', UNAVAILABLE))
        this.kill()
      }, this.opts.startTimeoutMs ?? 60_000)
      const lines = createInterface({ input: child.stdout })
      lines.on('line', (line) => {
        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(line) as Record<string, unknown>
        } catch {
          return
        }
        if (msg.type === 'ready') {
          clearTimeout(timeout)
          this.log.info('Processing worker started', { pid: msg.pid })
          resolve()
          return
        }
        this.onMessage(msg)
      })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        for (const line of chunk.split(/\r?\n/)) {
          if (!line.trim()) continue
          this.stderrTail.push(redact(line).slice(0, 500))
          if (this.stderrTail.length > 30) this.stderrTail.shift()
        }
      })
      child.on('error', (err) => {
        clearTimeout(timeout)
        if (this.child === child) {
          this.child = null
          this.ready = null
        }
        this.log.error('Processing worker failed to start', { err: String(err) })
        reject(new WorkerJobError('worker_unavailable', UNAVAILABLE))
      })
      child.on('exit', (code, signal) => {
        clearTimeout(timeout)
        // A worker we already replaced (killed after a cancel) must not affect the new one's job.
        if (this.child !== child) return
        this.child = null
        this.ready = null
        const job = this.current
        if (code !== 0 && code !== null) this.log.warn('Processing worker exited', { code, signal, stderr: this.stderrTail.slice(-8) })
        reject(new WorkerJobError('worker_unavailable', UNAVAILABLE))
        if (job && !job.killTimer) {
          this.finish(
            job,
            new WorkerJobError(
              'worker_crashed',
              'Processing stopped unexpectedly, possibly because the computer ran low on memory. Try again, or use a smaller photo or a shorter clip.',
            ),
          )
        }
      })
    })
    return this.ready
  }

  private onMessage(msg: Record<string, unknown>): void {
    const job = this.current
    if (!job || msg.id !== job.id) return
    if (msg.type === 'progress') {
      job.opts.onProgress?.(Number(msg.progress) || 0, String(msg.stage ?? ''))
    } else if (msg.type === 'result') {
      this.finish(job, { result: msg.result })
    } else if (msg.type === 'error') {
      this.finish(job, new WorkerJobError(String(msg.code ?? 'internal'), String(msg.message ?? 'Processing failed.')))
    }
  }

  private send(msg: Record<string, unknown>): void {
    if (!this.child || this.child.stdin.destroyed) return
    this.child.stdin.write(`${JSON.stringify(msg)}\n`)
  }

  private armIdle(): void {
    this.clearIdle()
    if (!this.child) return
    this.idleTimer = setTimeout(() => {
      if (this.busy || !this.child) return
      this.log.info('Stopping idle processing worker')
      const child = this.child
      child.stdin.end()
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill()
      }, 3000).unref()
    }, this.opts.idleMs ?? 60_000)
    this.idleTimer.unref()
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
  }

  private kill(): void {
    const child = this.child
    this.child = null
    this.ready = null
    if (child && child.exitCode === null && child.signalCode === null) child.kill()
  }
}

/** A clean environment: nothing from the user's shell may redirect which Python code runs. */
export function workerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const keep = ['PATH', 'SYSTEMROOT', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'LANG', 'LC_ALL']
  const out: NodeJS.ProcessEnv = { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', OMP_WAIT_POLICY: 'PASSIVE' }
  for (const k of keep) if (env[k] !== undefined) out[k] = env[k]
  return out
}

/** Keep the user's account name out of logs. */
export function redact(line: string): string {
  const home = homedir()
  return home && home.length > 2 ? line.split(home).join('~') : line
}
