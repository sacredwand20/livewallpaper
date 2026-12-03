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
  PetRepository,
  PlacementRepository,
  SettingsRepository,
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
    expect(s.display).toEqual({ petVisible: true, interaction: 'click-through', alwaysOnTop: false })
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

  it('activates one pet at a time', () => {
    const pets = new PetRepository(db)
    const a = pets.insert({ id: randomUUID(), name: 'A', species: 'cat', origin: 'user' })
    const b = pets.insert({ id: randomUUID(), name: 'B', species: 'dog', origin: 'user' })
    expect(pets.getActive()).toBeUndefined()
    pets.setActive(a.id)
    expect(pets.getActive()?.id).toBe(a.id)
    pets.setActive(b.id)
    expect(pets.getActive()?.id).toBe(b.id)
    expect(pets.list().filter((p) => p.isActive)).toHaveLength(1)
    pets.setActive(null)
    expect(pets.getActive()).toBeUndefined()
    expect(() => pets.setActive(randomUUID())).toThrow('Pet not found')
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
    pets.setActive(p.id)
    db.prepare('DELETE FROM pets WHERE id = ?').run(p.id)
    expect(db.prepare('SELECT count(*) AS n FROM pet_placement').get()).toEqual({ n: 0 })
  })
})
