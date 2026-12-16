import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureConnection, migrate } from '@mypet/database'
import { WallpaperService, sniffWallpaper } from './wallpaper-service'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...Buffer.from('IHDR'), 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0, 0, 0, 0])

let dir: string
let db: Database.Database
let svc: WallpaperService

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-wp-'))
  mkdirSync(join(dir, 'wallpapers'))
  db = new Database(join(dir, 'db.sqlite'))
  configureConnection(db)
  migrate(db)
  svc = new WallpaperService(db, join(dir, 'wallpapers'))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('sniffWallpaper', () => {
  it('recognises pictures and videos by their first bytes', () => {
    expect(sniffWallpaper(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ kind: 'image', animated: false })
    expect(sniffWallpaper(PNG)).toEqual({ kind: 'image', animated: false })
    expect(sniffWallpaper(Buffer.concat([PNG.subarray(0, 8), Buffer.from('....acTL....IDAT')]))).toEqual({ kind: 'image', animated: true })
    expect(sniffWallpaper(Buffer.from('GIF89a......'))).toEqual({ kind: 'image', animated: true })
    expect(sniffWallpaper(Buffer.from('RIFF....WEBPVP8X....ANIM'))).toEqual({ kind: 'image', animated: true })
    expect(sniffWallpaper(Buffer.from('RIFF....WEBPVP8 ....'))).toEqual({ kind: 'image', animated: false })
    expect(sniffWallpaper(Buffer.from('....ftypisom'))).toEqual({ kind: 'video', animated: true })
    expect(sniffWallpaper(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]))).toEqual({ kind: 'video', animated: true })
    expect(sniffWallpaper(Buffer.from('MZ this is a program'))).toBeNull()
  })
})

describe('WallpaperService', () => {
  it('copies a picture once, keeps the original, and deletes only its own copy', async () => {
    const src = join(dir, 'My Beach.png')
    writeFileSync(src, PNG)
    const first = await svc.importFile(src)
    expect(first.duplicate).toBe(false)
    expect(first.profile).toMatchObject({ name: 'My Beach', kind: 'image', animated: false })
    expect(first.profile.fileUrl).toMatch(/^mypet-asset:\/\/wallpapers\/[0-9a-f]{24}\.png$/)
    const copies = readdirSync(join(dir, 'wallpapers'))
    expect(copies).toHaveLength(1)
    expect(readFileSync(join(dir, 'wallpapers', copies[0] as string))).toEqual(PNG)

    const again = await svc.importFile(src)
    expect(again).toMatchObject({ duplicate: true, profile: { id: first.profile.id } })

    await svc.delete(first.profile.id)
    expect(readdirSync(join(dir, 'wallpapers'))).toHaveLength(0)
    expect(existsSync(src)).toBe(true)
  })

  it('refuses files that are not what their name says', async () => {
    const fake = join(dir, 'fake.png')
    writeFileSync(fake, 'MZ not a picture')
    await expect(svc.importFile(fake)).rejects.toThrow("isn't a picture or video")
    const exe = join(dir, 'tool.exe')
    writeFileSync(exe, PNG)
    await expect(svc.importFile(exe)).rejects.toThrow('Choose a JPEG')
    const empty = join(dir, 'empty.jpg')
    writeFileSync(empty, '')
    await expect(svc.importFile(empty)).rejects.toThrow('empty')
    const video = join(dir, 'clip.mp4')
    writeFileSync(video, PNG)
    await expect(svc.importFile(video)).rejects.toThrow("isn't a picture or video")
  })

  it('creates scenes, keeps a default, and saves the Windows wallpaper only once', () => {
    const scene = svc.ensureDefault(['a'])
    expect(scene).toMatchObject({ kind: 'environment', environment: 'meadow', petIds: ['a'] })
    expect(svc.ensureDefault([]).id).toBe(scene.id)
    expect(() => svc.update(svc.create({ name: 'Blue', kind: 'color', color: '#112233' }).id, { environment: 'night' })).toThrow('Only scenes')
    expect(svc.update(scene.id, { environment: 'night' }).environment).toBe('night')

    expect(svc.original()).toBeNull()
    svc.saveOriginal({ path: 'C:\\Users\\x\\first.jpg', style: '10', tile: '0' })
    svc.saveOriginal({ path: 'C:\\later.jpg', style: '2', tile: '0' })
    expect(svc.original()).toMatchObject({ path: 'C:\\Users\\x\\first.jpg', style: '10' })
    svc.changedWindowsWallpaper = true
    expect(svc.changedWindowsWallpaper).toBe(true)
    svc.forgetOriginal()
    expect(svc.original()).toBeNull()
    expect(svc.changedWindowsWallpaper).toBe(false)
  })
})
