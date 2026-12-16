// Windows CI: start the built desktop helper and ask it a few read-only questions, printing the
// answers, so a helper that can't start shows its error in the build log.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const exe = join(dirname(fileURLToPath(import.meta.url)), '..', 'build', 'generated', 'helper', 'mypet-desktop-helper.exe')
if (process.platform !== 'win32' || !existsSync(exe)) {
  console.log('[helper-smoke] skipped (Windows with the built helper only)')
  process.exit(0)
}
const commands = ['hello', 'probe', 'fullscreen', 'get-wallpaper', 'pointer-watch on', 'pointer-watch off', 'nonsense']
const proc = spawn(exe, ['0'], { stdio: ['pipe', 'pipe', 'pipe'] })
let out = ''
let err = ''
proc.stdout.on('data', (d) => (out += d))
proc.stderr.on('data', (d) => (err += d))
proc.on('exit', (code) => console.log(`[helper-smoke] exited with ${code}`))
commands.forEach((c, i) => proc.stdin.write(`${i + 1} ${c}\n`))
const deadline = Date.now() + 15_000
while (Date.now() < deadline && out.split('\n').filter((l) => l.startsWith('{"id"')).length < commands.length && proc.exitCode === null) {
  await new Promise((r) => setTimeout(r, 100))
}
proc.stdin.end()
await new Promise((r) => setTimeout(r, 500))
console.log(out.trim())
if (err.trim()) console.log(`[helper-smoke] stderr: ${err.trim()}`)
const replies = out.split('\n').filter((l) => l.startsWith('{"id"')).map((l) => JSON.parse(l))
const ok = out.includes('{"event":"ready"}') && replies.length === commands.length && replies.filter((r) => r.ok).length === commands.length - 1
console.log(`[helper-smoke] ${ok ? 'passed' : 'FAILED'}: ${replies.length}/${commands.length} replies`)
process.exit(ok ? 0 : 1)
