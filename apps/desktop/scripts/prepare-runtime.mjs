#!/usr/bin/env node
/**
 * Builds the self-contained processing runtime that the installer bundles, so users never need
 * to install Python or download anything:
 *
 *   build/generated/runtime/python   CPython (python-build-standalone) + hash-locked wheels
 *   build/generated/runtime/worker   the processing worker (services/worker)
 *   build/generated/runtime/models   the BiRefNet general-lite model
 *
 * Every download is pinned in runtime.lock.json / services/worker/requirements.lock and its
 * SHA-256 is checked. Downloads are cached in MYPET_DOWNLOAD_CACHE (default ~/.cache/mypet-build).
 * Finally the bundled worker is started and removes the background from a synthetic test photo,
 * so a broken runtime fails the build instead of reaching users.
 *
 * Usage: node scripts/prepare-runtime.mjs [--skip-smoke-test]
 *        node scripts/prepare-runtime.mjs --smoke <resources dir>   (test a packaged app's runtime)
 *        node scripts/prepare-runtime.mjs --model-only              (download + verify the model into
 *                                                                    ~/.cache/mypet-models for development and CI)
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repo = resolve(appDir, '..', '..')
const lock = JSON.parse(readFileSync(join(appDir, 'runtime.lock.json'), 'utf8'))
const out = join(appDir, 'build', 'generated', 'runtime')
const cache = process.env.MYPET_DOWNLOAD_CACHE || join(homedir(), '.cache', 'mypet-build')
const target = `${process.platform}-${process.arch}`
const win = process.platform === 'win32'

const log = (msg) => console.log(`[runtime] ${msg}`)

function sha256(file) {
  return new Promise((ok, fail) => {
    const h = createHash('sha256')
    createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => ok(h.digest('hex')))
      .on('error', fail)
  })
}

/** Download once into the cache and verify. Uses curl (present on Windows 10+ and CI images). */
async function fetchVerified(url, expected, name = decodeURIComponent(basename(new URL(url).pathname))) {
  mkdirSync(cache, { recursive: true })
  const file = join(cache, `${expected.slice(0, 12)}-${name}`)
  if (existsSync(file) && (await sha256(file)) === expected) {
    log(`cached ${name}`)
    return file
  }
  log(`downloading ${name}`)
  const part = `${file}.part`
  execFileSync('curl', ['-fL', '--retry', '4', '--retry-delay', '3', '--silent', '--show-error', '-o', part, url], { stdio: 'inherit' })
  const got = await sha256(part)
  if (got !== expected) {
    rmSync(part, { force: true })
    throw new Error(`Checksum mismatch for ${name}: expected ${expected}, got ${got}`)
  }
  renameSync(part, file)
  return file
}

function pythonExe(dir) {
  return win ? join(dir, 'python.exe') : join(dir, 'bin', 'python3')
}

function prune(pyDir) {
  const lib = win ? join(pyDir, 'Lib') : join(pyDir, 'lib', readdirSync(join(pyDir, 'lib')).find((d) => /^python3\.\d+$/.test(d)))
  // Parts of CPython the worker never uses: test suites, GUI toolkits, IDLE, headers, pip.
  const drop = [
    join(lib, 'test'),
    join(lib, 'idlelib'),
    join(lib, 'tkinter'),
    join(lib, 'turtledemo'),
    join(lib, 'ensurepip'),
    join(lib, 'lib2to3'),
    join(pyDir, 'include'),
    join(pyDir, 'tcl'),
    join(pyDir, 'Scripts'),
    join(pyDir, 'share', 'man'),
  ]
  for (const p of drop) rmSync(p, { recursive: true, force: true })
  const site = join(lib, 'site-packages')
  for (const d of readdirSync(site)) if (/^pip(-|$)/.test(d)) rmSync(join(site, d), { recursive: true, force: true })
  if (!win) for (const d of readdirSync(join(pyDir, 'bin'))) if (/^(pip|idle|pydoc|2to3)/.test(d)) rmSync(join(pyDir, 'bin', d), { force: true })
}

function dirSize(p) {
  const s = statSync(p)
  if (!s.isDirectory()) return s.size
  return readdirSync(p).reduce((n, c) => n + dirSize(join(p, c)), 0)
}

/** Start the bundled worker and run a real background removal on a synthetic photo. */
async function smokeTest(base = out) {
  const work = mkdtempSync(join(tmpdir(), 'mypet-runtime-smoke-'))
  try {
    const py = pythonExe(join(base, 'python'))
    const photo = join(work, 'synthetic.jpg')
    execFileSync(py, ['-E', '-s', '-B', join(appDir, 'e2e', 'fixtures', 'make_scene.py'), join(repo, 'assets', 'builtin-pets', 'sample-chelsea', 'cutout.png'), photo])
    const child = spawn(py, ['-E', '-s', '-B', join(base, 'worker', 'run_worker.py'), '--model', join(base, 'models', lock.model.file), '--cache-dir', join(work, 'cache'), '--root', work], {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: { SYSTEMROOT: process.env.SYSTEMROOT ?? '', PATH: process.env.PATH ?? '', PYTHONUTF8: '1' },
    })
    const results = new Map()
    let buf = ''
    child.stdout.on('data', (d) => {
      buf += d.toString('utf8')
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        if (!line.trim()) continue
        const msg = JSON.parse(line)
        if (msg.type === 'result' || msg.type === 'error') results.set(msg.id, msg)
      }
    })
    const call = async (id, op, params, timeoutMs) => {
      child.stdin.write(`${JSON.stringify({ id, op, params })}\n`)
      const start = Date.now()
      while (!results.has(id)) {
        if (Date.now() - start > timeoutMs) throw new Error(`Smoke test: ${op} timed out`)
        if (child.exitCode !== null) throw new Error(`Smoke test: worker exited with ${child.exitCode}`)
        await new Promise((r) => setTimeout(r, 100))
      }
      const msg = results.get(id)
      if (msg.type === 'error') throw new Error(`Smoke test: ${op} failed: ${msg.code} ${msg.message}`)
      return msg.result
    }
    const hello = await call('h', 'hello', {}, 60_000)
    log(`worker: Python ${hello.python}, onnxruntime ${hello.onnxruntime}, OpenCV ${hello.opencv}, numpy ${hello.numpy}, Pillow ${hello.pillow}`)
    if (!hello.modelPresent) throw new Error('Smoke test: model not found by the worker')
    // Offline speech to text (whisper.cpp): the compiled engine must load; its model is optional.
    const speech = await call('v', 'speech_available', {}, 60_000)
    if (!speech.available) throw new Error('Smoke test: the speech recogniser (whisper.cpp) did not load')
    log(`speech recogniser loaded (whisper.cpp, ${speech.sampleRate} Hz)`)
    const t0 = Date.now()
    const seg = await call('s', 'segment_photo', { input: photo, outDir: join(work, 'pose') }, 600_000)
    const seconds = ((Date.now() - t0) / 1000).toFixed(1)
    const { width, height } = seg.cutout
    // The sample cat is 402 × 300 pixels in the synthetic photo.
    if (Math.abs(width - 402) > 30 || Math.abs(height - 300) > 30) throw new Error(`Smoke test: unexpected cut-out size ${width}×${height}`)
    log(`smoke test passed: cut-out ${width}×${height} in ${seconds} s (model check and load included, this machine)`)
    child.stdin.write(`${JSON.stringify({ id: 'x', op: 'shutdown' })}\n`)
    child.stdin.end()
    await new Promise((r) => (child.exitCode !== null ? r() : child.on('exit', r)))
    return { seconds: Number(seconds), versions: hello }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

async function main() {
  const smokeAt = process.argv.indexOf('--smoke')
  if (smokeAt >= 0) {
    const dir = resolve(process.argv[smokeAt + 1] ?? '')
    log(`testing the runtime in ${dir}`)
    await smokeTest(dir)
    return
  }
  if (process.argv.includes('--model-only')) {
    const model = await fetchVerified(lock.model.url, lock.model.sha256)
    const dest = join(homedir(), '.cache', 'mypet-models', lock.model.file)
    mkdirSync(dirname(dest), { recursive: true })
    if (!existsSync(dest) || (await sha256(dest)) !== lock.model.sha256) cpSync(model, dest)
    log(`model ready: ${dest}`)
    return
  }
  const t = lock.python.targets[target]
  if (!t) throw new Error(`No pinned Python runtime for ${target}. Supported: ${Object.keys(lock.python.targets).join(', ')}`)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })

  // 1. Python
  const archive = await fetchVerified(t.url, t.sha256)
  // Extract straight into the output folder: a rename from the OS temp folder fails
  // when it is on another drive (C: vs D: on Windows runners).
  execFileSync('tar', ['-xzf', archive, '-C', out], { stdio: 'inherit' })
  if (!existsSync(join(out, 'python'))) throw new Error('The Python archive did not contain a python/ folder.')
  const py = pythonExe(join(out, 'python'))
  log(`Python ${execFileSync(py, ['-c', 'import sys; print(sys.version.split()[0])']).toString().trim()}`)

  // 2. Worker dependencies, every wheel checked against requirements.lock
  execFileSync(
    py,
    ['-E', '-s', '-m', 'pip', 'install', '--require-hashes', '--only-binary=:all:', '--no-deps', '--no-cache-dir', '--disable-pip-version-check', '--no-warn-script-location', '-r', join(repo, 'services', 'worker', 'requirements.lock')],
    { stdio: 'inherit', env: { ...process.env, PIP_CONFIG_FILE: win ? 'NUL' : '/dev/null', PYTHONNOUSERSITE: '1' } },
  )
  prune(join(out, 'python'))

  // 3. Worker code
  mkdirSync(join(out, 'worker'), { recursive: true })
  cpSync(join(repo, 'services', 'worker', 'run_worker.py'), join(out, 'worker', 'run_worker.py'))
  cpSync(join(repo, 'services', 'worker', 'mypet_worker'), join(out, 'worker', 'mypet_worker'), {
    recursive: true,
    filter: (src) => !src.includes('__pycache__') && !src.endsWith('.pyc'),
  })

  // 4. Model
  const model = await fetchVerified(lock.model.url, lock.model.sha256)
  if (statSync(model).size !== lock.model.size) throw new Error('Model size mismatch')
  mkdirSync(join(out, 'models'), { recursive: true })
  cpSync(model, join(out, 'models', lock.model.file))

  // 5. Record what was bundled
  const manifest = {
    target,
    python: { version: lock.python.version, release: lock.python.release, sha256: t.sha256 },
    model: { file: lock.model.file, sha256: lock.model.sha256, size: lock.model.size },
    requirementsLockSha256: await sha256(join(repo, 'services', 'worker', 'requirements.lock')),
    sizes: {},
  }
  for (const part of ['python', 'worker', 'models']) manifest.sizes[part] = dirSize(join(out, part))
  writeFileSync(join(out, 'runtime-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  log(`sizes (MB): ${Object.entries(manifest.sizes).map(([k, v]) => `${k} ${(v / 1e6).toFixed(1)}`).join(', ')}`)

  if (!process.argv.includes('--skip-smoke-test')) await smokeTest()
  log('done')
}

main().catch((err) => {
  console.error(`[runtime] ${err.message}`)
  process.exit(1)
})
