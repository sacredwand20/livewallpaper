import type BetterSqlite3 from 'better-sqlite3'
import { MIGRATIONS, type Migration } from './migrations'

type DB = BetterSqlite3.Database

export interface MigrateOptions {
  /** Called once, before the first pending migration, when upgrading an existing database. */
  backup?: (fromVersion: number) => void
  migrations?: readonly Migration[]
}

export interface MigrateResult {
  from: number
  to: number
  applied: number[]
}

export class DatabaseTooNewError extends Error {
  constructor(
    readonly found: number,
    readonly supported: number,
  ) {
    super(
      `This pet library was saved by a newer version of the app (schema ${found}; this version supports ${supported}). ` +
        'Install the latest version to open it. Your data has not been changed.',
    )
    this.name = 'DatabaseTooNewError'
  }
}

export function schemaVersion(db: DB): number {
  return Number(db.pragma('user_version', { simple: true }))
}

/** Apply connection settings every time the database is opened. */
export function configureConnection(db: DB): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 3000')
  db.pragma('synchronous = NORMAL')
}

/**
 * Bring the schema up to date. Each migration runs in its own transaction together with
 * its user_version bump, so a failure leaves the database at the last good version.
 */
export function migrate(db: DB, options: MigrateOptions = {}): MigrateResult {
  const migrations = [...(options.migrations ?? MIGRATIONS)].sort((a, b) => a.version - b.version)
  const target = migrations.reduce((max, m) => Math.max(max, m.version), 0)
  const from = schemaVersion(db)
  if (from > target) throw new DatabaseTooNewError(from, target)

  const pending = migrations.filter((m) => m.version > from)
  if (pending.length > 0 && from > 0) options.backup?.(from)

  const applied: number[] = []
  for (const m of pending) {
    db.transaction(() => {
      db.exec(m.sql)
      db.pragma(`user_version = ${Math.trunc(m.version)}`)
    })()
    applied.push(m.version)
  }
  return { from, to: schemaVersion(db), applied }
}

/** Consistent snapshot of the whole database into a new file (VACUUM INTO). */
export function backupDatabase(db: DB, targetFile: string): void {
  const escaped = targetFile.replaceAll("'", "''")
  db.exec(`VACUUM INTO '${escaped}'`)
}
