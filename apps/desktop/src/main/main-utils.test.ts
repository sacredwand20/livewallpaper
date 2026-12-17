import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isInside, parseRange, resolveAssetUrl } from './asset-path'
import { builtinPetsDir, dataPathsFor, resolveDataRoot } from './paths'

describe('data folder', () => {
  const base = { appData: '/home/u/.config', folderName: 'MyPetDesktop' }

  it('uses LOCALAPPDATA on Windows', () => {
    const root = resolveDataRoot({ ...base, platform: 'win32', env: { LOCALAPPDATA: '/c/Users/u/AppData/Local' } })
    expect(root).toBe(join('/c/Users/u/AppData/Local', 'MyPetDesktop'))
  })

  it('falls back to appData elsewhere or when LOCALAPPDATA is missing or relative', () => {
    expect(resolveDataRoot({ ...base, platform: 'linux', env: {} })).toBe(join('/home/u/.config', 'MyPetDesktop'))
    expect(resolveDataRoot({ ...base, platform: 'win32', env: { LOCALAPPDATA: 'relative' } })).toBe(join('/home/u/.config', 'MyPetDesktop'))
  })

  it('honours MYPET_DATA_DIR', () => {
    expect(resolveDataRoot({ ...base, platform: 'win32', env: { MYPET_DATA_DIR: ' /tmp/x ', LOCALAPPDATA: '/c' } })).toBe(resolve('/tmp/x'))
  })

  it('keeps the portable build’s data next to its .exe (Windows only)', () => {
    const env = { PORTABLE_EXECUTABLE_DIR: '/d/USB/MyPet', LOCALAPPDATA: '/c/Users/u/AppData/Local' }
    expect(resolveDataRoot({ ...base, platform: 'win32', env })).toBe(join('/d/USB/MyPet', 'MyPetDesktop-data'))
    expect(resolveDataRoot({ ...base, platform: 'linux', env })).toBe(join('/home/u/.config', 'MyPetDesktop'))
    expect(resolveDataRoot({ ...base, platform: 'win32', env: { ...env, MYPET_DATA_DIR: '/tmp/t' } })).toBe(resolve('/tmp/t'))
  })

  it('keeps every subfolder inside the root', () => {
    const p = dataPathsFor('/data/MyPetDesktop')
    for (const v of Object.values(p)) expect(isInside('/data/MyPetDesktop', v)).toBe(true)
  })

  it('finds bundled pets in resources when packaged and in the repo during development', () => {
    expect(builtinPetsDir(true, '/opt/app/resources', '/x')).toBe(join('/opt/app/resources', 'builtin-pets'))
    expect(builtinPetsDir(false, '/r', '/repo/apps/desktop')).toBe(resolve('/repo/assets/builtin-pets'))
  })
})

describe('asset URL guard', () => {
  const roots = { builtin: '/res/builtin-pets', pets: '/data/pets' }
  const r = (u: string) => resolveAssetUrl(u, 'mypet-asset', roots)

  it('resolves valid image URLs inside their root', () => {
    expect(r('mypet-asset://builtin/sample-chelsea/cutout.png')).toEqual({
      file: join('/res/builtin-pets', 'sample-chelsea', 'cutout.png'),
      root: '/res/builtin-pets',
      contentType: 'image/png',
    })
    expect(r('mypet-asset://pets/0b6f/frames/0001.webp')?.contentType).toBe('image/webp')
  })

  it.each([
    'mypet-asset://builtin/../secret.png',
    'mypet-asset://builtin/%2e%2e/secret.png',
    'mypet-asset://builtin/a%2F..%2F..%2Fsecret.png',
    'mypet-asset://builtin/a%5C..%5Csecret.png',
    'mypet-asset://builtin/.hidden.png',
    'mypet-asset://builtin/a/..png',
    'mypet-asset://builtin/a/b.exe',
    'mypet-asset://builtin/a/pet.json',
    'mypet-asset://builtin/a/b.png%00.txt',
    'mypet-asset://builtin/C:%5Cwindows%5Cx.png',
    'mypet-asset://other/a.png',
    'mypet-asset://__proto__/a.png',
    'mypet-asset://user:pw@builtin/a.png',
    'mypet-asset://builtin:99/a.png',
    'file:///etc/passwd',
    'https://example.com/a.png',
    'mypet-asset://builtin/',
    'mypet-asset://builtin/a/b/c/d/e/f/g.png',
    'not a url',
  ])('rejects %s', (u) => {
    expect(r(u)).toBeNull()
  })
})

describe('log redaction', () => {
  it('replaces the home folder, including JSON-escaped Windows paths', async () => {
    const { redactHome } = await import('./logger')
    const home = 'C:\\Users\\Alex'
    const line = `x {"dataDir":${JSON.stringify(`${home}\\AppData\\Local\\MyPetDesktop`)}} at ${home}\\app\\main.js`
    const out = redactHome(line, home)
    expect(out).not.toContain('Alex')
    expect(out).toContain('"dataDir":"~\\\\AppData\\\\Local\\\\MyPetDesktop"')
    expect(redactHome('/home/sam/x', '/home/sam')).toBe('~/x')
    expect(redactHome('nothing here', '')).toBe('nothing here')
  })
})

describe('video byte ranges', () => {
  it('parses single ranges and refuses impossible ones', () => {
    expect(parseRange(null, 1000)).toBeNull()
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 })
    expect(parseRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRange('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 })
    expect(parseRange('bytes=1000-', 1000)).toBe('unsatisfiable')
    expect(parseRange('bytes=50-10', 1000)).toBe('unsatisfiable')
    expect(parseRange('bytes=-0', 1000)).toBe('unsatisfiable')
    expect(parseRange('bytes=0-1,5-6', 1000)).toBeNull()
    expect(parseRange('items=0-1', 1000)).toBeNull()
  })

  it('serves video types and still refuses other files', () => {
    const roots = { pets: '/data/pets' }
    expect(resolveAssetUrl('mypet-asset://pets/p1/originals/a.mp4', 'mypet-asset', roots)?.contentType).toBe('video/mp4')
    expect(resolveAssetUrl('mypet-asset://pets/p1/originals/a.webm', 'mypet-asset', roots)?.contentType).toBe('video/webm')
    expect(resolveAssetUrl('mypet-asset://pets/p1/originals/a.avi', 'mypet-asset', roots)).toBeNull()
    expect(resolveAssetUrl('mypet-asset://pets/p1/manifest.json', 'mypet-asset', roots)).toBeNull()
  })
})
