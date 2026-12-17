import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import type BetterSqlite3 from 'better-sqlite3'
import {
  backupDatabase,
  insertPetRows,
  MIGRATIONS,
  migrate,
  PET_ROW_TABLES,
  petTableColumns,
  readPetRows,
  schemaVersion,
  type PetRows,
} from '@mypet/database'
import {
  BACKUP_MANIFEST,
  BackupManifestSchema,
  PET_PACKAGE_MANIFEST,
  PetPackageManifestSchema,
  type BackupManifest,
  type BackupStatus,
  type PetImportResult,
  type PetPackageManifest,
  type RestoreCheck,
} from '@mypet/shared-types'
import type { DataPaths } from '../paths'
import type { Logger } from '../logger'
import { ArchiveError, describeFiles, removeTemp, extractArchive, isSafeArchivePath, listTree, verifyAgainstManifest, writeArchive, type SourceFile } from './archive'
import type { PetFiles } from './pet-files'
import type { PetService } from './pet-service'

const LATEST_SCHEMA = Math.max(...MIGRATIONS.map((m) => m.version))
const ID = /^[A-Za-z0-9-]{8,64}$/
/** Folders of the data folder a backup holds. Keys, logs, caches, browser data and older backups are left out. */
export const BACKUP_FOLDERS = ['db', 'pets', 'wallpapers', 'generation'] as const
const PACKAGE_LIMITS = { maxEntries: 50_000, maxTotalBytes: 16 * 1024 ** 3 }
const BACKUP_LIMITS = { maxEntries: 500_000, maxTotalBytes: 256 * 1024 ** 3 }

export class BackupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupError'
  }
}

const stamp = (): string => new Date().toISOString().replace(/[:.]/g, '-')

/**
 * Pet packages (one pet, to share or move) and backups (everything). Importing never overwrites a pet: an
 * imported pet always gets new ids and a name nobody else has. A restore is staged and checked first, and
 * only applied on the next start, with the replaced data moved aside (never deleted).
 */
export class BackupService {
  private readonly stagingRoot: string
  private pendingImport: string | null = null

  constructor(
    private readonly d: {
      db: BetterSqlite3.Database
      paths: DataPaths
      appVersion: string
      pets: PetService
      files: PetFiles
      log: Logger
      /** Set at start-up when a restore was just applied. */
      restoredKeptAt?: string | null
    },
  ) {
    this.stagingRoot = join(d.paths.root, 'staging')
  }

  status(): BackupStatus {
    return { restoredKeptAt: this.d.restoredKeptAt ?? null, restoreStaged: existsSync(restoreMarker(this.d.paths)) }
  }

  // ---- pet packages ----------------------------------------------------------------------------

  async exportPet(petId: string, target: string): Promise<{ bytes: number; files: number }> {
    const pet = this.d.pets.require(petId)
    if (pet.origin === 'builtin') throw new BackupError("Sample pets can't be exported. Export one of your own pets instead.")
    const rows = readPetRows(this.d.db, petId)
    // Media added on Windows before 0.4.0 was stored as `originals\x.jpg`; packages always use '/'.
    for (const r of rows.pet_media) if (typeof r.stored_file === 'string') r.stored_file = r.stored_file.replace(/\\/g, '/')
    if ([...rows.pet_poses, ...rows.pet_animations].some((r) => r.status === 'pending')) {
      throw new BackupError(`${pet.name} is still being prepared. Try again when processing has finished.`)
    }
    const files = await listTree(this.d.files.petDir(petId), 'pet', ['tmp'])
    const manifest: PetPackageManifest = {
      format: 'mypet-pet',
      formatVersion: 1,
      appVersion: this.d.appVersion,
      schemaVersion: schemaVersion(this.d.db),
      exportedAt: new Date().toISOString(),
      petId,
      name: pet.name,
      rows,
      files: await describeFiles(files),
    }
    const bytes = await writeArchive(target, PET_PACKAGE_MANIFEST, manifest, files)
    this.d.log.info('Pet exported', { files: files.length, bytes })
    return { bytes, files: files.length }
  }

  /**
   * Import a pet package as a new pet. When the same pet (or one with exactly the same photos and videos)
   * is already in the library, nothing is added unless `allowDuplicate` is set: the file is kept in mind so
   * the user can confirm with importPending().
   */
  async importPet(file: string, allowDuplicate = false): Promise<PetImportResult> {
    const dir = join(this.stagingRoot, `import-${randomUUID()}`)
    try {
      const written = await extractArchive(file, dir, {
        ...PACKAGE_LIMITS,
        allowed: (p) => p === PET_PACKAGE_MANIFEST || p.startsWith('pet/'),
      })
      if (!written.has(PET_PACKAGE_MANIFEST)) throw new ArchiveError("This file isn't a MyPet pet package.")
      const manifest = this.parsePackage(await readFile(join(dir, PET_PACKAGE_MANIFEST), 'utf8'))
      verifyAgainstManifest(written, manifest.files, PET_PACKAGE_MANIFEST)
      this.checkRows(manifest)

      const existing = this.findDuplicate(manifest)
      if (existing && !allowDuplicate) {
        this.pendingImport = file
        return { status: 'duplicate', existingName: existing, packageName: manifest.name }
      }
      this.pendingImport = null

      const ids = new Map<string, string>()
      for (const table of ['pet_media', 'pet_poses', 'pet_animations'] as const) for (const r of manifest.rows[table]) ids.set(String(r.id), randomUUID())
      const newId = randomUUID()
      const name = this.freeName(manifest.name)
      await this.d.files.copyIntoNewPet(join(dir, 'pet'), newId, ids)
      try {
        insertPetRows(this.d.db, manifest.rows as PetRows, manifest.petId, newId, name, ids)
      } catch (err) {
        await this.d.files.removePet(newId)
        this.d.log.warn('Pet package rows refused', err)
        throw new BackupError("This pet package couldn't be added: its details don't fit this version of MyPet.")
      }
      // Work that never finished can't be resumed here.
      this.d.pets.recoverInterrupted()
      this.d.log.info('Pet imported', { files: manifest.files.length })
      return { status: 'imported', petId: newId, name }
    } finally {
      await removeTemp(dir, (m, e) => this.d.log.warn(m, e))
    }
  }

  /** Import the package that was held back as a possible duplicate, as a separate pet. */
  async importPending(): Promise<PetImportResult> {
    const file = this.pendingImport
    if (!file) return { status: 'cancelled' }
    return this.importPet(file, true)
  }

  private parsePackage(text: string): PetPackageManifest {
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      throw new ArchiveError("This file isn't a MyPet pet package.")
    }
    const parsed = PetPackageManifestSchema.safeParse(json)
    if (!parsed.success) {
      this.d.log.warn('Pet package manifest refused', { issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) })
      const format = (json as { format?: unknown })?.format
      throw new ArchiveError(format === 'mypet-backup' ? 'This is a full backup. Use Restore from a backup in Settings.' : "This file isn't a MyPet pet package, or it's damaged.")
    }
    if (parsed.data.schemaVersion > LATEST_SCHEMA) throw new ArchiveError('This pet was exported by a newer version of MyPet. Update MyPet to import it.')
    return parsed.data
  }

  /** The rows must describe exactly one pet, with ids, columns and file references this version understands. */
  private checkRows(m: PetPackageManifest): void {
    const bad = (why: string): never => {
      this.d.log.warn('Pet package refused', { why })
      throw new ArchiveError("This pet package is damaged or wasn't made by MyPet.")
    }
    const rows = m.rows as PetRows
    if (rows.pets[0]?.id !== m.petId) bad('pet id')
    const seen = new Set<string>([m.petId])
    const files = new Set(m.files.map((f) => f.path))
    for (const table of PET_ROW_TABLES) {
      const columns = petTableColumns(this.d.db, table)
      for (const r of rows[table]) {
        for (const c of Object.keys(r)) if (!columns.has(c)) bad(`column ${table}.${c}`)
        if (table !== 'pets' && r.pet_id !== m.petId) bad('row of another pet')
        if (table !== 'pets' && table !== 'pet_behaviors') {
          const id = r.id
          if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) bad('asset id')
          seen.add(id as string)
        }
        if (table === 'pet_media') {
          if (typeof r.stored_file === 'string') r.stored_file = r.stored_file.replace(/\\/g, '/')
          const stored = r.stored_file
          if (typeof stored !== 'string' || !isSafeArchivePath(stored) || !files.has(`pet/${stored}`)) bad('media file')
        }
      }
    }
  }

  private findDuplicate(m: PetPackageManifest): string | null {
    const same = this.d.pets.get(m.petId)
    if (same && same.origin === 'user') return same.name
    const shas = m.rows.pet_media.map((r) => String(r.sha256)).sort()
    if (!shas.length) return null
    for (const p of this.d.pets.pets.list()) {
      if (p.origin !== 'user') continue
      const theirs = this.d.pets.media.listForPet(p.id).map((x) => x.sha256).sort()
      if (theirs.length === shas.length && theirs.every((s, i) => s === shas[i])) return p.name
    }
    return null
  }

  private freeName(wanted: string): string {
    const taken = new Set(this.d.pets.pets.list().map((x) => x.name.toLowerCase()))
    if (!taken.has(wanted.toLowerCase())) return wanted
    const base = wanted.slice(0, 45)
    let name = `${base} (imported)`
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (imported ${n})`
    return name
  }

  // ---- backups -------------------------------------------------------------------------------

  async createBackup(target: string): Promise<{ bytes: number; files: number }> {
    const work = join(this.stagingRoot, `backup-${randomUUID()}`)
    await mkdir(join(work, 'db'), { recursive: true })
    try {
      backupDatabase(this.d.db, join(work, 'db', 'mypet.db'))
      const files: SourceFile[] = [{ path: 'db/mypet.db', abs: join(work, 'db', 'mypet.db') }]
      const petDirs = await listTree(this.d.paths.pets, 'pets')
      files.push(...petDirs.filter((f) => f.path.split('/')[2] !== 'tmp'))
      files.push(...(await listTree(this.d.paths.wallpapers, 'wallpapers')))
      files.push(...(await listTree(join(this.d.paths.root, 'generation'), 'generation')))
      const manifest: BackupManifest = {
        format: 'mypet-backup',
        formatVersion: 1,
        appVersion: this.d.appVersion,
        schemaVersion: schemaVersion(this.d.db),
        createdAt: new Date().toISOString(),
        petCount: this.d.pets.pets.list().filter((p) => p.origin === 'user').length,
        files: await describeFiles(files),
      }
      const bytes = await writeArchive(target, BACKUP_MANIFEST, manifest, files)
      this.d.log.info('Backup made', { files: files.length, bytes })
      return { bytes, files: files.length }
    } finally {
      await removeTemp(work, (m, e) => this.d.log.warn(m, e))
    }
  }

  /**
   * Check a backup and unpack it next to the current data. Nothing in use is touched: confirmRestore() marks it
   * to be swapped in on the next start, and cancelRestore() deletes the unpacked copy.
   */
  async stageRestore(file: string): Promise<RestoreCheck & { status: 'ready' }> {
    await this.cancelRestore()
    const dir = restoreStaging(this.d.paths)
    const written = await extractArchive(file, dir, {
      ...BACKUP_LIMITS,
      allowed: (p) => p === BACKUP_MANIFEST || BACKUP_FOLDERS.some((f) => p.startsWith(`${f}/`)),
    }).catch(async (err) => {
      await removeTemp(dir, (m, e) => this.d.log.warn(m, e))
      throw err
    })
    try {
      if (!written.has(BACKUP_MANIFEST)) throw new ArchiveError("This file isn't a MyPet backup.")
      let json: unknown
      try {
        json = JSON.parse(await readFile(join(dir, BACKUP_MANIFEST), 'utf8'))
      } catch {
        throw new ArchiveError("This file isn't a MyPet backup.")
      }
      const parsed = BackupManifestSchema.safeParse(json)
      if (!parsed.success) {
        throw new ArchiveError((json as { format?: unknown })?.format === 'mypet-pet' ? 'This is a pet package. Use Import a pet on the My Pets page.' : "This file isn't a MyPet backup, or it's damaged.")
      }
      const m = parsed.data
      verifyAgainstManifest(written, m.files, BACKUP_MANIFEST)
      if (!written.has('db/mypet.db')) throw new ArchiveError('This backup has no pet library in it.')
      checkBackupDatabase(join(dir, 'db', 'mypet.db'))
      const bytes = m.files.reduce((n, f) => n + f.bytes, 0)
      return { status: 'ready', createdAt: m.createdAt, appVersion: m.appVersion, petCount: m.petCount, bytes }
    } catch (err) {
      await removeTemp(dir, (m, e) => this.d.log.warn(m, e))
      throw err
    }
  }

  /** Mark the staged backup to be applied on the next start. */
  async confirmRestore(): Promise<void> {
    if (!existsSync(join(restoreStaging(this.d.paths), 'db', 'mypet.db'))) throw new BackupError('Choose the backup again.')
    await writeFile(restoreMarker(this.d.paths), JSON.stringify({ stagedAt: new Date().toISOString() }))
    this.d.log.info('Restore staged; it will be applied on restart')
  }

  async cancelRestore(): Promise<void> {
    await rm(restoreMarker(this.d.paths), { force: true })
    await rm(restoreStaging(this.d.paths), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }

  /** Remove leftovers of imports or backups interrupted by a crash. */
  async cleanStaging(): Promise<void> {
    if (existsSync(restoreMarker(this.d.paths))) return
    await rm(this.stagingRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

const restoreStaging = (paths: DataPaths): string => join(paths.root, 'staging', 'restore')
const restoreMarker = (paths: DataPaths): string => join(paths.root, 'restore-pending.json')

/**
 * The backup's database must open, pass SQLite's integrity check, be no newer than this app, and have exactly
 * the tables, indexes and triggers this app's own migrations create for its version (so a crafted file can't
 * bring its own triggers or views).
 */
export function checkBackupDatabase(file: string): void {
  let db: BetterSqlite3.Database
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
  } catch {
    throw new ArchiveError("The pet library in this backup can't be opened.")
  }
  try {
    db.pragma('trusted_schema = OFF')
    db.pragma('cell_size_check = ON')
    let version: number
    let integrity: unknown
    let schema: string[]
    try {
      version = schemaVersion(db)
      integrity = db.pragma('integrity_check', { simple: true })
      schema = describeSchema(db)
    } catch {
      throw new ArchiveError("The pet library in this backup is damaged.")
    }
    if (version > LATEST_SCHEMA) throw new ArchiveError('This backup was made by a newer version of MyPet. Update MyPet to restore it.')
    if (version < 1) throw new ArchiveError("The pet library in this backup is empty or damaged.")
    if (integrity !== 'ok') throw new ArchiveError('The pet library in this backup is damaged.')
    const reference = new Database(':memory:')
    try {
      migrate(reference, { migrations: MIGRATIONS.filter((m) => m.version <= version) })
      const expected = describeSchema(reference)
      if (expected.length !== schema.length || expected.some((s, i) => s !== schema[i])) {
        throw new ArchiveError("The pet library in this backup wasn't made by MyPet.")
      }
    } finally {
      reference.close()
    }
  } finally {
    db.close()
  }
}

function describeSchema(db: BetterSqlite3.Database): string[] {
  return (db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all() as { type: string; name: string; sql: string | null }[]).map(
    (r) => `${r.type}|${r.name}|${(r.sql ?? '').replace(/\s+/g, ' ').trim()}`,
  )
}

/**
 * At start-up, before the database is opened: swap a confirmed restore in. The data it replaces is moved to
 * backups/before-restore-<time>/ (never deleted). If any step fails, everything is moved back.
 * Returns the folder the old data was moved to, or null when there was nothing to do.
 */
export function applyPendingRestore(paths: DataPaths, log: Pick<Logger, 'info' | 'error'>): string | null {
  const marker = restoreMarker(paths)
  if (!existsSync(marker)) return null
  const staged = restoreStaging(paths)
  if (!existsSync(join(staged, 'db', 'mypet.db'))) {
    rmSync(marker, { force: true })
    return null
  }
  const keep = join(paths.backups, `before-restore-${stamp()}`)
  mkdirSync(keep, { recursive: true })
  const moved: [string, string][] = []
  const move = (from: string, to: string): void => {
    renameSync(from, to)
    moved.push([from, to])
  }
  try {
    for (const f of BACKUP_FOLDERS) {
      const current = join(paths.root, f)
      if (existsSync(current)) move(current, join(keep, f))
      if (existsSync(join(staged, f))) move(join(staged, f), current)
      else mkdirSync(current, { recursive: true })
    }
    writeFileSync(join(keep, 'README.txt'), 'MyPet Desktop moved your data here before restoring a backup. You can delete this folder once you are happy with the restore.\n')
  } catch (err) {
    log.error('Restore failed; putting the previous data back', err)
    for (const [from, to] of moved.reverse()) {
      try {
        if (existsSync(from)) rmSync(from, { recursive: true, force: true })
        renameSync(to, from)
      } catch (e) {
        log.error('Could not move data back', e)
      }
    }
    rmSync(marker, { force: true })
    return null
  }
  rmSync(marker, { force: true })
  rmSync(staged, { recursive: true, force: true })
  try {
    const stagingRoot = join(paths.root, 'staging')
    if (existsSync(stagingRoot)) rmSync(stagingRoot, { recursive: true, force: true })
  } catch {
    // leftovers are removed on a later start
  }
  log.info('Backup restored; previous data kept', { folder: keep })
  return keep
}
