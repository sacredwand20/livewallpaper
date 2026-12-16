import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveWorkerRuntime, type WorkerRuntime } from './runtime'
import { WorkerClient, WorkerJobError, isCancelled, redact, workerEnv } from './worker-client'

const fixture = resolve(__dirname, '__fixtures__', 'fake-worker.mjs')
const fake: WorkerRuntime = { command: process.execPath, args: [fixture], model: '/m.onnx', bundledDir: null }
const quiet = { info() {}, warn() {}, error() {} }
const clients: WorkerClient[] = []
const make = (runtime = fake, extra = {}): WorkerClient => {
  const c = new WorkerClient(runtime, { roots: ['/data'], cacheDir: '/cache', cancelGraceMs: 300, idleMs: 200, ...extra }, quiet)
  clients.push(c)
  return c
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
afterEach(() => clients.splice(0).forEach((c) => c.dispose()))

describe('WorkerClient', () => {
  it('starts on demand, passes model and data roots, and returns results', async () => {
    const c = make()
    expect(c.running).toBe(false)
    const { promise } = c.run<{ params: unknown; args: string[] }>('echo', { a: 1 })
    const res = await promise
    expect(res.params).toEqual({ a: 1 })
    expect(res.args).toEqual(['--model', '/m.onnx', '--cache-dir', '/cache', '--root', '/data'])
    expect(c.running).toBe(true)
  })

  it('runs jobs one at a time, in order', async () => {
    const c = make()
    const order: number[] = []
    await Promise.all([1, 2, 3].map((n) => c.run('echo', { n }).promise.then(() => order.push(n))))
    expect(order).toEqual([1, 2, 3])
  })

  it('reports progress and readable errors', async () => {
    const c = make()
    const stages: number[] = []
    const slow = c.run('slow', {}, { onProgress: (p) => stages.push(p) })
    await wait(150)
    c.cancel(slow.id)
    await expect(slow.promise).rejects.toSatisfy(isCancelled)
    expect(stages.length).toBeGreaterThan(1)
    await expect(c.run('fail', {}).promise).rejects.toMatchObject({ code: 'no_subject', message: 'No pet was found.' })
  })

  it('cancels queued jobs without running them', async () => {
    const c = make()
    const first = c.run('slow', {})
    const second = c.run('echo', {})
    c.cancel(second.id)
    await expect(second.promise).rejects.toSatisfy(isCancelled)
    c.cancel(first.id)
    await expect(first.promise).rejects.toSatisfy(isCancelled)
  })

  it('kills a worker that ignores cancel, and starts a fresh one for the next job', async () => {
    const c = make()
    const stuck = c.run('stuck', {})
    await wait(100)
    c.cancel(stuck.id)
    await expect(stuck.promise).rejects.toSatisfy(isCancelled)
    await expect(c.run('echo', { again: true }).promise).resolves.toMatchObject({ params: { again: true } })
  })

  it('recovers from a crash', async () => {
    const c = make()
    await expect(c.run('crash', {}).promise).rejects.toMatchObject({ code: 'worker_crashed' })
    await expect(c.run('echo', {}).promise).resolves.toBeTruthy()
  })

  it('stops when idle and restarts later', async () => {
    const c = make()
    await c.run('echo', {}).promise
    expect(c.running).toBe(true)
    await wait(600)
    expect(c.running).toBe(false)
    await expect(c.run('echo', {}).promise).resolves.toBeTruthy()
  })

  it('gives a readable error when the runtime is missing', async () => {
    const c = make({ ...fake, command: join(tmpdir(), 'no-such-python-here') })
    const err = (await c.run('echo', {}).promise.catch((e: unknown) => e)) as WorkerJobError
    expect(err).toBeInstanceOf(WorkerJobError)
    expect(err.code).toBe('worker_unavailable')
    expect(err.message).toMatch(/Reinstall/)
  })

  it('rejects everything on dispose', async () => {
    const c = make()
    const job = c.run('stuck', {})
    await wait(50)
    c.dispose()
    await expect(job.promise).rejects.toMatchObject({ code: 'stopped' })
    await expect(c.run('echo', {}).promise).rejects.toMatchObject({ code: 'stopped' })
  })
})

describe('worker environment', () => {
  it('drops variables that could redirect Python', () => {
    const env = workerEnv({ PATH: '/bin', PYTHONPATH: '/evil', PYTHONHOME: '/evil', PYTHONSTARTUP: '/evil.py', SECRET_TOKEN: 'x' })
    expect(env).toMatchObject({ PATH: '/bin', PYTHONUTF8: '1' })
    expect(env.PYTHONPATH).toBeUndefined()
    expect(env.SECRET_TOKEN).toBeUndefined()
  })

  it('redacts the home folder from log lines', () => {
    expect(redact(`File "${require('node:os').homedir()}/x.py"`)).toBe('File "~/x.py"')
  })

  it('resolves bundled paths in the installed app', () => {
    const r = resolveWorkerRuntime({ isPackaged: true, resourcesPath: 'C:\\App\\resources', appPath: '', platform: 'win32', env: {} })
    expect(r.command).toMatch(/python[\\/]python\.exe$/)
    expect(r.model).toMatch(/models[\\/]birefnet-general-lite\.onnx$/)
    expect(r.args.slice(0, 3)).toEqual(['-E', '-s', '-B'])
  })
})

// The real Python worker, when its dependencies are installed (CI installs them).
const repo = resolve(__dirname, '..', '..', '..', '..', '..')
const realRuntime = resolveWorkerRuntime({ isPackaged: false, resourcesPath: '', appPath: join(repo, 'apps', 'desktop'), platform: process.platform, env: process.env })
const hasPython = (() => {
  try {
    return require('node:child_process').spawnSync(realRuntime.command, ['-c', 'import numpy, onnxruntime, cv2, PIL'], { timeout: 30000 }).status === 0
  } catch {
    return false
  }
})()

describe.runIf(hasPython)('real Python worker', () => {
  it('answers hello and refuses paths outside its data folders', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mypet-worker-'))
    try {
      const c = new WorkerClient(realRuntime, { roots: [dir], cacheDir: join(dir, 'cache') }, quiet)
      clients.push(c)
      const hello = await c.run<Record<string, unknown>>('hello', {}).promise
      expect(hello).toMatchObject({ model: 'birefnet-general-lite', modelPresent: existsSync(realRuntime.model) })
      await expect(c.run('segment_photo', { input: '/etc/hosts', outDir: join(dir, 'x') }).promise).rejects.toMatchObject({
        code: 'invalid_params',
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
