import Database from 'better-sqlite3'
import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { backupDatabase, configureConnection, migrate } from '@mypet/database'
import type { DataPaths } from './paths'
import type { Logger } from './logger'

const KEEP_BACKUPS = 5

/** Open the pet library, upgrading the schema (with a backup first) when needed. */
export function openDatabase(paths: DataPaths, log: Logger): Database.Database {
  const db = new Database(paths.dbFile)
  try {
    configureConnection(db)
    const result = migrate(db, {
      backup: (from) => {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        const file = join(paths.backups, `mypet-schema${from}-${stamp}.db`)
        backupDatabase(db, file)
        log.info('Database backed up before upgrade', { file })
        pruneBackups(paths.backups)
      },
    })
    if (result.applied.length) log.info('Database schema updated', result)
    return db
  } catch (err) {
    db.close()
    throw err
  }
}

/** Remove the oldest automatic backups, keeping the newest few. Only touches files this app created. */
function pruneBackups(dir: string): void {
  const ours = readdirSync(dir)
    .filter((f) => /^mypet-schema\d+-[\dT-]+Z\.db$/.test(f))
    .sort()
  for (const f of ours.slice(0, Math.max(0, ours.length - KEEP_BACKUPS))) rmSync(join(dir, f), { force: true })
}
