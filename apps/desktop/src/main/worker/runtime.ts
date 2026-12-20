import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** How to start the local processing worker (Python + the background removal model). */
export interface WorkerRuntime {
  command: string
  args: string[]
  model: string
  /** Where the bundled runtime lives, for messages; null in development. */
  bundledDir: string | null
}

export interface RuntimeInput {
  isPackaged: boolean
  resourcesPath: string
  appPath: string
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
}

export const MODEL_FILE = 'birefnet-general-lite.onnx'

/**
 * Installed app: the Python runtime, worker code and model ship in resources/ (no Python install
 * needed). Development: system Python (or MYPET_PYTHON) and a downloaded model (MYPET_MODEL_PATH,
 * <repo>/.models, or ~/.cache/mypet-models).
 */
export function resolveWorkerRuntime(i: RuntimeInput): WorkerRuntime {
  if (i.isPackaged) {
    const base = i.resourcesPath
    const python = i.platform === 'win32' ? join(base, 'python', 'python.exe') : join(base, 'python', 'bin', 'python3')
    return {
      command: python,
      args: ['-E', '-s', '-B', join(base, 'worker', 'run_worker.py')],
      model: join(base, 'models', MODEL_FILE),
      bundledDir: base,
    }
  }
  const repo = resolve(i.appPath, '..', '..')
  const candidates = [
    i.env.MYPET_MODEL_PATH,
    join(repo, '.models', MODEL_FILE),
    join(homedir(), '.cache', 'mypet-models', MODEL_FILE),
  ].filter((p): p is string => !!p)
  return {
    command: i.env.MYPET_PYTHON || (i.platform === 'win32' ? 'python' : 'python3'),
    args: ['-E', '-s', '-B', join(repo, 'services', 'worker', 'run_worker.py')],
    model: candidates.find((p) => existsSync(p)) ?? (candidates[0] as string),
    bundledDir: null,
  }
}
