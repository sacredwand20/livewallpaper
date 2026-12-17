import Database from 'better-sqlite3'
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import yazl from 'yazl'
import { configureConnection, migrate } from '@mypet/database'
import { DEFAULT_PROFILE, PET_PACKAGE_MANIFEST } from '@mypet/shared-types'
import type { Logger } from '../logger'
import { dataPathsFor, ensureDataDirs, type DataPaths } from '../paths'
import { ArchiveError, extractArchive, isSafeArchivePath } from './archive'
import { applyPendingRestore, BackupService } from './backup-service'
import { PetFiles } from './pet-files'
import { PetService } from './pet-service'

const log = { info: () => {}, warn: (...a: unknown[]) => process.env.DEBUG_BACKUP && console.log(JSON.stringify(a)), error: () => {} } as unknown as Logger

interface Library {
  paths: DataPaths
  db: Database.Database
  pets: PetService
  backup: BackupService
}

let dir: string
let libs: Library[] = []

function library(name: string): Library {
  const paths = dataPathsFor(join(dir, name))
  ensureDataDirs(paths)
  const db = new Database(paths.dbFile)
  configureConnection(db)
  migrate(db)
  const files = new PetFiles(paths.pets)
  const pets = new PetService(db, [], files)
  const lib = { paths, db, pets, backup: new BackupService({ db, paths, appVersion: '0.0.0-test', pets, files, log }) }
  libs.push(lib)
  return lib
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-backup-'))
  libs = []
})
afterEach(() => {
  for (const l of libs) if (l.db.open) l.db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A pet with a photo, a ready cut-out, an approved animation, a sound and behaviour assignments, with files on disk. */
function makePet(lib: Library, name = 'Chelsea', n = 1) {
  const { pets } = lib
  const pet = pets.create({ ...DEFAULT_PROFILE, name })
  const mediaId = `1111111${n}-1111-4111-8111-111111111111`
  const soundId = `4444444${n}-4444-4444-8444-444444444444`
  const poseId = `2222222${n}-2222-4222-8222-222222222222`
  const animId = `3333333${n}-3333-4333-8333-333333333333`
  const f = pets.files
  mkdirSync(f.originalsDir(pet.id), { recursive: true })
  writeFileSync(join(f.originalsDir(pet.id), `${mediaId}.jpg`), 'original photo')
  writeFileSync(join(f.originalsDir(pet.id), `${soundId}.wav`), 'meow')
  mkdirSync(f.poseDir(pet.id, poseId), { recursive: true })
  writeFileSync(join(f.poseDir(pet.id, poseId), 'cutout.png'), 'cut-out')
  mkdirSync(f.animationDir(pet.id, animId), { recursive: true })
  writeFileSync(join(f.animationDir(pet.id, animId), 'frame_0000.png'), 'frame')
  mkdirSync(join(f.petDir(pet.id), 'tmp'), { recursive: true })
  writeFileSync(join(f.petDir(pet.id), 'tmp', 'x'), 'temporary')
  pets.media.insert({ id: mediaId, petId: pet.id, kind: 'photo', originalName: 'me.jpg', storedFile: `originals/${mediaId}.jpg`, sha256: 'a1', bytes: 14, width: 10, height: 10, durationMs: null })
  pets.media.insert({ id: soundId, petId: pet.id, kind: 'sound', originalName: 'meow.wav', storedFile: `originals/${soundId}.wav`, sha256: 'b2', bytes: 4, width: null, height: null, durationMs: null })
  pets.poses.insert({ id: poseId, petId: pet.id, mediaId })
  pets.poses.update(poseId, { status: 'ready', cutoutW: 10, cutoutH: 10 })
  pets.animations.insert({ id: animId, petId: pet.id, mediaId, name: 'Walk', source: 'video', paramsJson: JSON.stringify({ mediaId }) })
  pets.animations.update(animId, { status: 'ready', frameCount: 1 })
  pets.pets.update(pet.id, { mainPoseId: poseId })
  pets.assignBehavior(pet.id, 'walk', { kind: 'animation', id: animId })
  pets.assignSound(pet.id, 'petted', soundId)
  pets.pets.setActive(pet.id, true)
  return { pet, mediaId, soundId, poseId, animId }
}

async function zipOf(file: string, entries: { name: string; data: string | Buffer; mode?: number }[]): Promise<string> {
  const zip = new yazl.ZipFile()
  for (const e of entries) zip.addBuffer(Buffer.from(e.data), e.name, e.mode ? { mode: e.mode } : {})
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(file))
  return file
}

describe('archive safety', () => {
  it('accepts only plain relative names', () => {
    for (const ok of ['pet/originals/a.jpg', 'db/mypet.db', 'pets/x-1/animations/y/frame_0000.png']) expect(isSafeArchivePath(ok)).toBe(true)
    for (const bad of ['../x', '/etc/passwd', 'a/../b', 'C:/x', 'a\\b', 'pet/.hidden', 'pet/CON', 'pet/nul.txt', 'pet/a.', '', 'a//b', 'a/b/c/d/e/f/g/h/i']) {
      expect(isSafeArchivePath(bad), bad).toBe(false)
    }
  })

  it('refuses traversal, links, unexpected files and oversized archives before writing them', async () => {
    const allowed = { maxEntries: 10, maxTotalBytes: 1000, allowed: (p: string) => p.startsWith('pet/') }
    // A name made to climb out of the folder (patched in after writing, as yazl itself refuses it).
    const evil = await zipOf(join(dir, 'evil.zip'), [{ name: 'pet/evil.txt', data: 'x' }])
    const buf = readFileSync(evil)
    writeFileSync(evil, Buffer.from(buf.toString('latin1').split('pet/evil.txt').join('../evil.txt'), 'latin1'))
    await expect(extractArchive(evil, join(dir, 'out1'), allowed)).rejects.toBeInstanceOf(ArchiveError)
    expect(existsSync(join(dir, 'evil.txt'))).toBe(false)
    expect(existsSync(join(dir, 'out1'))).toBe(false)

    const link = await zipOf(join(dir, 'link.zip'), [{ name: 'pet/link', data: '/etc/passwd', mode: 0o120777 }])
    await expect(extractArchive(link, join(dir, 'out2'), allowed)).rejects.toThrow(/link or special file/)

    const other = await zipOf(join(dir, 'other.zip'), [{ name: 'somewhere/else.txt', data: 'x' }])
    await expect(extractArchive(other, join(dir, 'out3'), allowed)).rejects.toThrow(/unexpected file/)

    const big = await zipOf(join(dir, 'big.zip'), [{ name: 'pet/big.bin', data: Buffer.alloc(5000) }])
    await expect(extractArchive(big, join(dir, 'out4'), allowed)).rejects.toThrow(/too large/)

    const many = await zipOf(join(dir, 'many.zip'), Array.from({ length: 11 }, (_, i) => ({ name: `pet/${i}.txt`, data: 'x' })))
    await expect(extractArchive(many, join(dir, 'out5'), allowed)).rejects.toThrow(/too many/)

    writeFileSync(join(dir, 'not.zip'), 'hello')
    await expect(extractArchive(join(dir, 'not.zip'), join(dir, 'out6'), allowed)).rejects.toThrow(/isn't a MyPet archive/)
  })
})

describe('pet packages', () => {
  it('export and import: a separate pet with new ids, its files, settings and references, starting off the desktop', async () => {
    const a = library('a')
    const { pet, mediaId, soundId, poseId, animId } = makePet(a)
    const file = join(dir, 'chelsea.mypet')
    const out = await a.backup.exportPet(pet.id, file)
    expect(out.files).toBe(4) // photo, sound, cut-out, frame; not tmp

    const b = library('b')
    const r = await b.backup.importPet(file)
    expect(r).toMatchObject({ status: 'imported', name: 'Chelsea' })
    if (r.status !== 'imported') throw new Error()
    expect(r.petId).not.toBe(pet.id)
    const d = b.pets.detail(r.petId)
    expect(d.media).toHaveLength(2)
    const photo = d.media.find((m) => m.kind === 'photo')!
    const sound = d.media.find((m) => m.kind === 'sound')!
    const [p, an] = [d.poses[0]!, d.animations[0]!]
    for (const id of [photo.id, sound.id, p.id, an.id]) expect([mediaId, soundId, poseId, animId]).not.toContain(id)
    expect(b.pets.poses.get(p.id)?.mediaId).toBe(photo.id)
    expect(b.pets.animations.get(an.id)).toMatchObject({ mediaId: photo.id, approved: true, paramsJson: JSON.stringify({ mediaId: photo.id }) })
    expect(b.pets.pets.get(r.petId)).toMatchObject({ mainPoseId: p.id, origin: 'user', isActive: false })
    expect(b.pets.behaviors.listForPet(r.petId).map((x) => x.assetId)).toEqual([an.id])
    expect(b.pets.behaviorSettings(b.pets.require(r.petId)).sounds).toEqual({ petted: sound.id })
    const f = b.pets.files
    expect(readFileSync(f.storedPath(r.petId, `originals/${photo.id}.jpg`), 'utf8')).toBe('original photo')
    expect(readFileSync(join(f.poseDir(r.petId, p.id), 'cutout.png'), 'utf8')).toBe('cut-out')
    expect(existsSync(join(f.animationDir(r.petId, an.id), 'frame_0000.png'))).toBe(true)
    expect(existsSync(join(f.petDir(r.petId), 'tmp', 'x'))).toBe(false)
    // Nothing left behind in the staging folder.
    expect(readdirSync(join(b.paths.root, 'staging'))).toEqual([])
  })

  it('a pet whose media was stored with Windows separators (before 0.4.0) exports with / and imports', async () => {
    const a = library('a')
    const { pet, mediaId } = makePet(a)
    a.db.prepare('UPDATE pet_media SET stored_file = ? WHERE id = ?').run(`originals\\${mediaId}.jpg`, mediaId)
    const file = join(dir, 'chelsea.mypet')
    await a.backup.exportPet(pet.id, file)
    const b = library('b')
    const r = await b.backup.importPet(file)
    if (r.status !== 'imported') throw new Error(JSON.stringify(r))
    const photo = b.pets.media.listForPet(r.petId).find((m) => m.kind === 'photo')!
    expect(photo.storedFile).toBe(`originals/${photo.id}.jpg`)
    expect(readFileSync(b.pets.files.storedPath(r.petId, photo.storedFile), 'utf8')).toBe('original photo')
  })

  it('never overwrites: the same pet is reported as a duplicate, and imported as a separate copy only when confirmed', async () => {
    const a = library('a')
    const { pet } = makePet(a)
    const file = join(dir, 'chelsea.mypet')
    await a.backup.exportPet(pet.id, file)
    const before = a.pets.list().length
    expect(await a.backup.importPet(file)).toEqual({ status: 'duplicate', existingName: 'Chelsea', packageName: 'Chelsea' })
    expect(a.pets.list()).toHaveLength(before)
    const r = await a.backup.importPending()
    expect(r).toMatchObject({ status: 'imported', name: 'Chelsea (imported)' })
    expect(a.pets.list()).toHaveLength(before + 1)
    // The original is unchanged.
    expect(a.pets.detail(pet.id).media).toHaveLength(2)

    // A different pet with exactly the same photos and sounds also counts as a duplicate.
    const c = library('c')
    const other = makePet(c, 'Other')
    void other
    expect(await c.backup.importPet(file)).toMatchObject({ status: 'duplicate', existingName: 'Other' })
  })

  it('refuses damaged or crafted packages without adding anything', async () => {
    const a = library('a')
    const { pet } = makePet(a)
    const file = join(dir, 'chelsea.mypet')
    await a.backup.exportPet(pet.id, file)
    const b = library('b')

    // Re-pack the real package with one change at a time.
    const staged = join(dir, 'staged')
    await extractArchive(file, staged, { maxEntries: 100, maxTotalBytes: 1e9, allowed: () => true })
    const manifest = JSON.parse(readFileSync(join(staged, PET_PACKAGE_MANIFEST), 'utf8'))
    const files = (manifest.files as { path: string }[]).map((x) => ({ name: x.path, data: readFileSync(join(staged, ...x.path.split('/'))) }))
    const repack = (name: string, m: unknown, fs = files): Promise<string> => zipOf(join(dir, name), [{ name: PET_PACKAGE_MANIFEST, data: JSON.stringify(m) }, ...fs])
    const clone = (): typeof manifest => JSON.parse(JSON.stringify(manifest))

    const changed = files.map((x, i) => (i === 0 ? { ...x, data: Buffer.from('tampered') } : x))
    await expect(b.backup.importPet(await repack('t1.mypet', manifest, changed))).rejects.toThrow(/damaged/)

    await expect(b.backup.importPet(await repack('t2.mypet', manifest, [...files, { name: 'pet/extra.txt', data: Buffer.from('x') }]))).rejects.toThrow(/doesn't list/)

    const m3 = clone()
    m3.rows.pet_media[0].stored_file = '../../db/mypet.db'
    await expect(b.backup.importPet(await repack('t3.mypet', m3))).rejects.toThrow(/damaged or wasn't made by MyPet/)

    const m4 = clone()
    m4.rows.pet_poses[0].evil = 'x'
    await expect(b.backup.importPet(await repack('t4.mypet', m4))).rejects.toThrow(/damaged or wasn't made by MyPet/)

    const m5 = clone()
    m5.rows.pet_animations[0].pet_id = 'someone-elses-pet'
    await expect(b.backup.importPet(await repack('t5.mypet', m5))).rejects.toThrow(/damaged or wasn't made by MyPet/)

    const m6 = clone()
    m6.schemaVersion = 999
    await expect(b.backup.importPet(await repack('t6.mypet', m6))).rejects.toThrow(/newer version/)

    await expect(b.backup.importPet(await zipOf(join(dir, 't7.mypet'), [{ name: 'pet/a.png', data: 'x' }]))).rejects.toThrow(/isn't a MyPet pet package/)

    expect(b.pets.list()).toHaveLength(0)
    expect(readdirSync(b.paths.pets)).toEqual([])
  })

  it("won't export sample pets or pets still being prepared", async () => {
    const a = library('a')
    const { pet, poseId } = makePet(a)
    a.pets.poses.update(poseId, { status: 'pending' })
    await expect(a.backup.exportPet(pet.id, join(dir, 'x.mypet'))).rejects.toThrow(/still being prepared/)
    expect(existsSync(join(dir, 'x.mypet'))).toBe(false)
  })
})

describe('backups', () => {
  it('backup, then restore on the next start: the library comes back and the replaced data is kept', async () => {
    const a = library('a')
    const { pet } = makePet(a)
    writeFileSync(join(a.paths.wallpapers, 'w1.png'), 'wallpaper')
    mkdirSync(join(a.paths.root, 'secrets'), { recursive: true })
    writeFileSync(join(a.paths.root, 'secrets', 'anthropic.key'), 'encrypted key')
    const file = join(dir, 'all.mypetbackup')
    const made = await a.backup.createBackup(file)
    expect(made.files).toBe(6) // db, 4 pet files, wallpaper; never keys or logs

    // Things change after the backup...
    a.pets.pets.update(pet.id, { name: 'Renamed' })
    const later = makePet(a, 'Later pet', 2)
    void later

    const check = await a.backup.stageRestore(file)
    expect(check).toMatchObject({ status: 'ready', appVersion: '0.0.0-test', petCount: 1 })
    await a.backup.confirmRestore()
    expect(a.backup.status().restoreStaged).toBe(true)

    // ...the app restarts: the restore is applied before the library opens.
    a.db.close()
    const kept = applyPendingRestore(a.paths, log)
    expect(kept).toMatch(/before-restore-/)
    const db = new Database(a.paths.dbFile)
    const names = (db.prepare("SELECT name FROM pets WHERE origin = 'user'").all() as { name: string }[]).map((r) => r.name)
    db.close()
    expect(names).toEqual(['Chelsea'])
    expect(readFileSync(join(a.paths.wallpapers, 'w1.png'), 'utf8')).toBe('wallpaper')
    // The data that was replaced is kept, keys are left where they were, and nothing is applied twice.
    expect(existsSync(join(kept!, 'db', 'mypet.db'))).toBe(true)
    expect(readdirSync(join(kept!, 'pets'))).toHaveLength(2)
    expect(readFileSync(join(a.paths.root, 'secrets', 'anthropic.key'), 'utf8')).toBe('encrypted key')
    expect(applyPendingRestore(a.paths, log)).toBeNull()
  })

  it("refuses a backup whose library wasn't made by MyPet, and cancelling leaves nothing behind", async () => {
    const a = library('a')
    makePet(a)
    const file = join(dir, 'all.mypetbackup')
    await a.backup.createBackup(file)
    const staged = join(dir, 'staged')
    await extractArchive(file, staged, { maxEntries: 100, maxTotalBytes: 1e9, allowed: () => true })
    // Add a trigger of its own to the backed-up database and re-pack with a matching manifest.
    const dbFile = join(staged, 'db', 'mypet.db')
    const evil = new Database(dbFile)
    evil.exec('CREATE TRIGGER sneaky AFTER INSERT ON pets BEGIN DELETE FROM settings; END;')
    evil.close()
    const manifest = JSON.parse(readFileSync(join(staged, 'mypet-backup.json'), 'utf8'))
    const { sha256File } = await import('./archive')
    const entry = manifest.files.find((f: { path: string }) => f.path === 'db/mypet.db')
    Object.assign(entry, await sha256File(dbFile))
    const repacked = await zipOf(join(dir, 'evil.mypetbackup'), [
      { name: 'mypet-backup.json', data: JSON.stringify(manifest) },
      ...manifest.files.map((f: { path: string }) => ({ name: f.path, data: readFileSync(join(staged, ...f.path.split('/'))) })),
    ])
    await expect(a.backup.stageRestore(repacked)).rejects.toThrow(/wasn't made by MyPet/)
    expect(a.backup.status().restoreStaged).toBe(false)
    expect(existsSync(join(a.paths.root, 'staging', 'restore'))).toBe(false)

    await a.backup.stageRestore(file)
    await a.backup.cancelRestore()
    expect(existsSync(join(a.paths.root, 'staging', 'restore'))).toBe(false)
  })
})
