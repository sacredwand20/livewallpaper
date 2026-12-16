import Database from 'better-sqlite3'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@mypet/shared-types'
import {
  DatabaseTooNewError,
  LATEST_SCHEMA_VERSION,
  AnimationRepository,
  BehaviorRepository,
  MediaRepository,
  PetRepository,
  PlacementRepository,
  PoseRepository,
  SettingsRepository,
  WallpaperRepository,
  AppStateRepository,
  backupDatabase,
  configureConnection,
  migrate,
  schemaVersion,
} from './index'

let dir: string
let file: string
let db: Database.Database

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-db-'))
  file = join(dir, 'mypet.db')
  db = new Database(file)
  configureConnection(db)
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('migrations', () => {
  it('creates the schema on a new database without a backup', () => {
    let backups = 0
    const result = migrate(db, { backup: () => backups++ })
    expect(result.from).toBe(0)
    expect(result.to).toBe(LATEST_SCHEMA_VERSION)
    expect(backups).toBe(0)
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(['pets', 'pet_placement', 'settings']))
  })

  it('is idempotent', () => {
    migrate(db)
    expect(migrate(db).applied).toEqual([])
    expect(schemaVersion(db)).toBe(LATEST_SCHEMA_VERSION)
  })

  it('backs up before upgrading an existing database and keeps existing rows', () => {
    migrate(db)
    const pets = new PetRepository(db)
    const id = randomUUID()
    pets.insert({ id, name: 'Mochi', species: 'cat', origin: 'user' })
    const backupFile = join(dir, 'backup.db')
    const extra = { version: LATEST_SCHEMA_VERSION + 1, name: 'test column', sql: 'ALTER TABLE pets ADD COLUMN test_col TEXT' }
    const result = migrate(db, {
      migrations: [{ version: 1, name: 'x', sql: '' }, extra],
      backup: () => backupDatabase(db, backupFile),
    })
    expect(result.applied).toEqual([extra.version])
    expect(existsSync(backupFile)).toBe(true)
    expect(pets.get(id)?.name).toBe('Mochi')
    const copy = new Database(backupFile, { readonly: true })
    expect(schemaVersion(copy)).toBe(LATEST_SCHEMA_VERSION)
    copy.close()
  })

  it('rolls back a failing migration and stays at the previous version', () => {
    migrate(db)
    const bad = { version: LATEST_SCHEMA_VERSION + 1, name: 'bad', sql: 'CREATE TABLE ok_table (x); SELECT * FROM missing_table;' }
    expect(() => migrate(db, { migrations: [{ version: 1, name: 'x', sql: '' }, bad] })).toThrow()
    expect(schemaVersion(db)).toBe(LATEST_SCHEMA_VERSION)
    const t = db.prepare("SELECT name FROM sqlite_master WHERE name='ok_table'").get()
    expect(t).toBeUndefined()
  })

  it('refuses to open a database from a newer app version', () => {
    db.pragma(`user_version = ${LATEST_SCHEMA_VERSION + 5}`)
    expect(() => migrate(db)).toThrow(DatabaseTooNewError)
  })
})

describe('settings', () => {
  beforeEach(() => migrate(db))

  it('returns defaults when nothing is stored', () => {
    expect(new SettingsRepository(db).getAll()).toEqual(DEFAULT_SETTINGS)
  })

  it('persists patches across connections', () => {
    new SettingsRepository(db).update({ display: { alwaysOnTop: false, interaction: 'click-through' } })
    db.close()
    db = new Database(file)
    const s = new SettingsRepository(db).getAll()
    expect(s.display).toEqual({ petVisible: true, interaction: 'click-through', alwaysOnTop: false, desktopOnly: false })
    expect(s.startup).toEqual(DEFAULT_SETTINGS.startup)
  })

  it('recovers from corrupt or partially invalid stored values', () => {
    const ts = new Date().toISOString()
    db.prepare('INSERT INTO settings VALUES (?, ?, ?)').run('display', '{not json', ts)
    db.prepare('INSERT INTO settings VALUES (?, ?, ?)').run('startup', JSON.stringify({ launchAtLogin: 'yes', startHidden: true }), ts)
    const s = new SettingsRepository(db).getAll()
    expect(s.display).toEqual(DEFAULT_SETTINGS.display)
    expect(s.startup).toEqual({ launchAtLogin: false, startHidden: true })
  })

  it('rejects invalid patches', () => {
    const repo = new SettingsRepository(db)
    // @ts-expect-error invalid value on purpose
    expect(() => repo.update({ display: { interaction: 'sideways' } })).toThrow()
  })
})

describe('pets and placement', () => {
  beforeEach(() => migrate(db))

  it('activates several pets, hides and deactivates them', () => {
    const pets = new PetRepository(db)
    const a = pets.insert({ id: randomUUID(), name: 'A', species: 'cat', origin: 'user' })
    const b = pets.insert({ id: randomUUID(), name: 'B', species: 'dog', origin: 'user' })
    expect(pets.getActive()).toBeUndefined()
    pets.setActive(a.id, true)
    pets.setActive(b.id, true)
    expect(pets.listActive().map((p) => p.id)).toEqual([a.id, b.id])
    expect(pets.getActive()?.id).toBe(b.id)
    pets.setHidden(a.id, true)
    expect(pets.get(a.id)).toMatchObject({ isActive: true, isHidden: true })
    pets.setActive(a.id, false)
    expect(pets.listActive().map((p) => p.id)).toEqual([b.id])
    pets.deactivateAll()
    expect(pets.getActive()).toBeUndefined()
    expect(() => pets.setActive(randomUUID(), true)).toThrow('Pet not found')
  })

  it('stores and edits profile fields', () => {
    const pets = new PetRepository(db)
    const p = pets.insert({ id: randomUUID(), name: 'Mochi', species: 'cat', origin: 'user', personality: 'playful', activityLevel: 4 })
    expect(p).toMatchObject({ personality: 'playful', activityLevel: 4, restingSpot: 'taskbar', breed: null })
    const next = pets.update(p.id, { breed: 'Tabby', birthday: '2020-04-01', name: 'Mochi Jr' })
    expect(next).toMatchObject({ breed: 'Tabby', birthday: '2020-04-01', name: 'Mochi Jr' })
    expect(() => pets.update(p.id, { activityLevel: 9 })).toThrow()
    expect(() => pets.update(randomUUID(), { name: 'X' })).toThrow('Pet not found')
  })

  it('rejects invalid names and duplicate builtin keys', () => {
    const pets = new PetRepository(db)
    expect(() => pets.insert({ id: randomUUID(), name: '', species: 'cat', origin: 'user' })).toThrow()
    pets.insert({ id: randomUUID(), name: 'S', species: 'cat', origin: 'builtin', builtinKey: 'sample' })
    expect(() => pets.insert({ id: randomUUID(), name: 'S2', species: 'cat', origin: 'builtin', builtinKey: 'sample' })).toThrow()
  })

  it('stores placement with defaults and clamps values', () => {
    const pets = new PetRepository(db)
    const p = pets.insert({ id: randomUUID(), name: 'A', species: 'cat', origin: 'user' })
    const placement = new PlacementRepository(db)
    expect(placement.get(p.id)).toMatchObject({ xNorm: 0.82, yNorm: 1, scale: 1, opacity: 1, displayKey: null })
    const next = placement.update(p.id, { scale: 9, opacity: 0, xNorm: 0.3, displayKey: '1@0,0,1920x1080' })
    expect(next).toMatchObject({ scale: 3, opacity: 0.2, xNorm: 0.3, displayKey: '1@0,0,1920x1080' })
    expect(placement.resetPosition(p.id, 0.82, 1)).toMatchObject({ displayKey: null, xNorm: 0.82, scale: 3 })
  })

  it('deletes placement with its pet', () => {
    const pets = new PetRepository(db)
    const p = pets.insert({ id: randomUUID(), name: 'A', species: 'cat', origin: 'user' })
    pets.setActive(p.id, true)
    db.prepare('DELETE FROM pets WHERE id = ?').run(p.id)
    expect(db.prepare('SELECT count(*) AS n FROM pet_placement').get()).toEqual({ n: 0 })
  })
})

describe('pet assets', () => {
  beforeEach(() => migrate(db))

  const setup = () => {
    const pets = new PetRepository(db)
    const pet = pets.insert({ id: randomUUID(), name: 'A', species: 'cat', origin: 'user' })
    const other = pets.insert({ id: randomUUID(), name: 'B', species: 'dog', origin: 'user' })
    return { pets, pet, other }
  }

  it('tracks media, poses and their status', () => {
    const { pet } = setup()
    const media = new MediaRepository(db)
    const m = media.insert({ id: randomUUID(), petId: pet.id, kind: 'photo', originalName: 'cat.jpg', storedFile: 'originals/x.jpg', sha256: 'ab', bytes: 10, width: null, height: null, durationMs: null })
    expect(media.findBySha(pet.id, 'ab')?.id).toBe(m.id)
    const poses = new PoseRepository(db)
    const pose = poses.insert({ id: randomUUID(), petId: pet.id, mediaId: m.id })
    expect(pose.status).toBe('pending')
    expect(poses.update(pose.id, { status: 'ready', cutoutW: 100, cutoutH: 80, keepJson: '[0]' })).toMatchObject({ status: 'ready', cutoutW: 100 })
    expect(() => poses.update(pose.id, { softness: 99 })).toThrow()
    media.delete(m.id)
    expect(poses.get(pose.id)?.mediaId).toBeNull()
  })

  it('marks jobs interrupted by a crash as failed', () => {
    const { pet } = setup()
    const poses = new PoseRepository(db)
    const anims = new AnimationRepository(db)
    poses.insert({ id: randomUUID(), petId: pet.id, mediaId: null })
    anims.insert({ id: randomUUID(), petId: pet.id, mediaId: null, name: 'Walk', source: 'video' })
    expect(poses.failInterrupted('stopped')).toBe(1)
    expect(anims.failInterrupted('stopped')).toBe(1)
    expect(poses.listForPet(pet.id)[0]).toMatchObject({ status: 'failed', error: 'stopped' })
  })

  it('assigns only the pet\'s own artwork to behaviours and cleans up on delete', () => {
    const { pets, pet, other } = setup()
    const poses = new PoseRepository(db)
    const anims = new AnimationRepository(db)
    const behaviors = new BehaviorRepository(db)
    const pose = poses.insert({ id: randomUUID(), petId: pet.id, mediaId: null })
    const foreign = poses.insert({ id: randomUUID(), petId: other.id, mediaId: null })
    const walk = anims.insert({ id: randomUUID(), petId: pet.id, mediaId: null, name: 'Walk', source: 'video' })
    behaviors.assign(pet.id, 'sit', { kind: 'pose', id: pose.id })
    behaviors.assign(pet.id, 'walk', { kind: 'animation', id: walk.id })
    expect(() => behaviors.assign(pet.id, 'sleep', { kind: 'pose', id: foreign.id })).toThrow("doesn't belong")
    pets.update(pet.id, { mainPoseId: pose.id, profilePoseId: pose.id })
    expect(behaviors.listForPet(pet.id)).toHaveLength(2)
    poses.delete(pose.id)
    anims.delete(walk.id)
    expect(behaviors.listForPet(pet.id)).toHaveLength(0)
    expect(pets.get(pet.id)).toMatchObject({ mainPoseId: null, profilePoseId: null })
  })

  it('removes everything with the pet', () => {
    const { pets, pet } = setup()
    new PoseRepository(db).insert({ id: randomUUID(), petId: pet.id, mediaId: null })
    pets.setActive(pet.id, true)
    pets.delete(pet.id)
    for (const t of ['pet_poses', 'pet_placement', 'pet_behaviors', 'pet_media']) {
      expect(db.prepare(`SELECT count(*) AS n FROM ${t}`).get()).toEqual({ n: 0 })
    }
  })
})

describe('wallpapers', () => {
  beforeEach(() => {
    migrate(db)
  })

  it('stores profiles, display assignments and app state', () => {
    const repo = new WallpaperRepository(db)
    const meadow = repo.create({ name: 'Meadow', kind: 'environment', environment: 'meadow' })
    const photo = repo.create({ name: 'Beach photo', kind: 'image', fileName: 'a.jpg', fileSha256: 'abc' })
    expect(repo.list().map((w) => w.name)).toEqual(['Meadow', 'Beach photo'])
    expect(repo.findBySha('abc')?.id).toBe(photo.id)
    const petA = randomUUID()
    const updated = repo.update(meadow.id, { petIds: [petA, petA], petScale: 1.5, fit: 'contain' })
    expect(updated).toMatchObject({ petIds: [petA], petScale: 1.5, fit: 'contain', environment: 'meadow' })
    repo.removePet(petA)
    expect(repo.get(meadow.id)?.petIds).toEqual([])
    expect(() => repo.update(meadow.id, { petScale: 5 })).toThrow()

    repo.assign('display-1', meadow.id)
    repo.assign('display-2', photo.id)
    repo.assign('display-2', meadow.id)
    expect([...repo.assignments()]).toEqual([
      ['display-1', meadow.id],
      ['display-2', meadow.id],
    ])
    repo.delete(meadow.id)
    expect(repo.assignments().size).toBe(0)
    repo.assign('display-1', photo.id)
    repo.assign('display-1', null)
    expect(repo.assignments().size).toBe(0)

    const state = new AppStateRepository(db)
    expect(state.get('original-wallpaper')).toBeNull()
    state.set('original-wallpaper', { path: 'C:/x.jpg' })
    expect(state.get('original-wallpaper')).toEqual({ path: 'C:/x.jpg' })
    state.delete('original-wallpaper')
    expect(state.get('original-wallpaper')).toBeNull()
  })
})
