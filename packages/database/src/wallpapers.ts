import type BetterSqlite3 from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type { EnvironmentId, WallpaperFit, WallpaperKind, WallpaperPatch } from '@mypet/shared-types'

type DB = BetterSqlite3.Database

const now = (): string => new Date().toISOString()

export interface WallpaperRow {
  id: string
  name: string
  kind: WallpaperKind
  environment: EnvironmentId | null
  /** File name of the copy inside the app's wallpapers folder. */
  fileName: string | null
  fileSha256: string | null
  animated: boolean
  color: string
  fit: WallpaperFit
  petIds: string[]
  petScale: number
  createdAt: string
  updatedAt: string
}

interface RawRow {
  id: string
  name: string
  kind: WallpaperKind
  environment: EnvironmentId | null
  file_name: string | null
  file_sha256: string | null
  animated: number
  color: string
  fit: WallpaperFit
  pets_json: string
  pet_scale: number
  created_at: string
  updated_at: string
}

function parsePets(json: string): string[] {
  try {
    const v = JSON.parse(json) as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const fromRaw = (r: RawRow): WallpaperRow => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  environment: r.environment,
  fileName: r.file_name,
  fileSha256: r.file_sha256,
  animated: r.animated === 1,
  color: r.color,
  fit: r.fit,
  petIds: parsePets(r.pets_json),
  petScale: r.pet_scale,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export interface NewWallpaper {
  name: string
  kind: WallpaperKind
  environment?: EnvironmentId | null
  fileName?: string | null
  fileSha256?: string | null
  animated?: boolean
  color?: string
  petIds?: string[]
}

export class WallpaperRepository {
  constructor(private readonly db: DB) {}

  list(): WallpaperRow[] {
    return (this.db.prepare('SELECT * FROM wallpaper_profiles ORDER BY created_at, rowid').all() as RawRow[]).map(fromRaw)
  }

  get(id: string): WallpaperRow | null {
    const r = this.db.prepare('SELECT * FROM wallpaper_profiles WHERE id = ?').get(id) as RawRow | undefined
    return r ? fromRaw(r) : null
  }

  findBySha(sha: string): WallpaperRow | null {
    const r = this.db.prepare('SELECT * FROM wallpaper_profiles WHERE file_sha256 = ?').get(sha) as RawRow | undefined
    return r ? fromRaw(r) : null
  }

  create(w: NewWallpaper): WallpaperRow {
    const id = randomUUID()
    const t = now()
    this.db
      .prepare(
        `INSERT INTO wallpaper_profiles (id, name, kind, environment, file_name, file_sha256, animated, color, pets_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        w.name,
        w.kind,
        w.environment ?? null,
        w.fileName ?? null,
        w.fileSha256 ?? null,
        w.animated ? 1 : 0,
        w.color ?? '#2f3b52',
        JSON.stringify(w.petIds ?? []),
        t,
        t,
      )
    return this.get(id) as WallpaperRow
  }

  update(id: string, patch: WallpaperPatch): WallpaperRow {
    const cur = this.get(id)
    if (!cur) throw new Error('That wallpaper no longer exists.')
    const next = { ...cur, ...patch }
    this.db
      .prepare('UPDATE wallpaper_profiles SET name = ?, environment = ?, color = ?, fit = ?, pets_json = ?, pet_scale = ?, updated_at = ? WHERE id = ?')
      .run(next.name, next.environment, next.color, next.fit, JSON.stringify([...new Set(next.petIds)]), next.petScale, now(), id)
    return this.get(id) as WallpaperRow
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM wallpaper_profiles WHERE id = ?').run(id)
  }

  /** A pet was deleted: take it out of every wallpaper. */
  removePet(petId: string): void {
    for (const w of this.list()) {
      if (w.petIds.includes(petId)) this.update(w.id, { petIds: w.petIds.filter((p) => p !== petId) })
    }
  }

  // ---- which display shows which wallpaper ----

  assignments(): Map<string, string> {
    const rows = this.db.prepare('SELECT display_key, profile_id FROM wallpaper_displays').all() as { display_key: string; profile_id: string }[]
    return new Map(rows.map((r) => [r.display_key, r.profile_id]))
  }

  assign(displayKey: string, profileId: string | null): void {
    if (profileId === null) this.db.prepare('DELETE FROM wallpaper_displays WHERE display_key = ?').run(displayKey)
    else
      this.db
        .prepare('INSERT INTO wallpaper_displays (display_key, profile_id) VALUES (?, ?) ON CONFLICT(display_key) DO UPDATE SET profile_id = excluded.profile_id')
        .run(displayKey, profileId)
  }
}

/** Small key/value facts the app keeps (JSON values). */
export class AppStateRepository {
  constructor(private readonly db: DB) {}

  get<T>(key: string): T | null {
    const r = this.db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
    if (!r) return null
    try {
      return JSON.parse(r.value) as T
    } catch {
      return null
    }
  }

  set(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .run(key, JSON.stringify(value), now())
  }

  delete(key: string): void {
    this.db.prepare('DELETE FROM app_state WHERE key = ?').run(key)
  }
}
