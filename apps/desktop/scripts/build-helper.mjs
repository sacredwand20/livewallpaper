// Builds the small Windows desktop helper (native/desktop-helper/DesktopHelper.cs) with the C#
// compiler that is part of the .NET Framework 4.x in every Windows 10 and 11. Nothing is
// downloaded. On other systems it only checks that the source compiles, when Mono's mcs exists.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = join(here, '..', 'native', 'desktop-helper', 'DesktopHelper.cs')
const outDir = join(here, '..', 'build', 'generated', 'helper')
const out = join(outDir, 'mypet-desktop-helper.exe')
const args = ['/nologo', '/optimize+', '/target:winexe', '/platform:anycpu', '/langversion:5', '/r:System.Windows.Forms.dll', `/out:${out}`, source]

if (process.platform === 'win32') {
  const windir = process.env.WINDIR ?? 'C:\\Windows'
  const csc = ['Framework64', 'Framework'].map((f) => join(windir, 'Microsoft.NET', f, 'v4.0.30319', 'csc.exe')).find((p) => existsSync(p))
  if (!csc) throw new Error('The .NET Framework C# compiler (csc.exe) was not found.')
  mkdirSync(outDir, { recursive: true })
  execFileSync(csc, args, { stdio: 'inherit' })
  console.log(`[helper] built ${out} (${statSync(out).size} bytes)`)
} else {
  try {
    execFileSync('mcs', ['-langversion:5', '-target:winexe', '-r:System.Windows.Forms.dll', `-out:${join(outDir, 'check.exe')}`, source], { stdio: 'inherit' })
    console.log('[helper] source compiles (checked with Mono; the real build happens on Windows)')
  } catch (err) {
    if (err.code === 'ENOENT') console.log('[helper] skipped: Windows only (install Mono mcs to check the source here)')
    else throw err
  }
}
