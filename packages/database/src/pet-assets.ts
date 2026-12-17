import type BetterSqlite3 from 'better-sqlite3'

type DB = BetterSqlite3.Database
const now = (): string => new Date().toISOString()

// ---- media (imported originals) ------------------------------------------------------------

export type MediaKind = 'photo' | 'video' | 'animation' | 'sound'

export interface MediaRecord {
  id: string
  petId: string
  kind: MediaKind
  originalName: string
  storedFile: string
  sha256: string
  bytes: number
  width: number | null
  height: number | null
  durationMs: number | null
  /** JSON worked out by the app after import (e.g. a video's frame rate and preview images). */
  metaJson: string | null
  createdAt: string
}

interface MediaRow {
  id: string
  pet_id: string
  kind: MediaKind
  original_name: string
  stored_file: string
  sha256: string
  bytes: number
  width: number | null
  height: number | null
  duration_ms: number | null
  meta_json: string | null
  created_at: string
}

const toMedia = (r: MediaRow): MediaRecord => ({
  id: r.id,
  petId: r.pet_id,
  kind: r.kind,
  originalName: r.original_name,
  storedFile: r.stored_file,
  sha256: r.sha256,
  bytes: r.bytes,
  width: r.width,
  height: r.height,
  durationMs: r.duration_ms,
  metaJson: r.meta_json,
  createdAt: r.created_at,
})

export class MediaRepository {
  constructor(private readonly db: DB) {}

  insert(m: Omit<MediaRecord, 'createdAt' | 'metaJson'> & { metaJson?: string | null }): MediaRecord {
    this.db
      .prepare(
        `INSERT INTO pet_media (id, pet_id, kind, original_name, stored_file, sha256, bytes, width, height, duration_ms, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(m.id, m.petId, m.kind, m.originalName, m.storedFile, m.sha256, m.bytes, m.width, m.height, m.durationMs, m.metaJson ?? null, now())
    return this.get(m.id) as MediaRecord
  }

  get(id: string): MediaRecord | undefined {
    const r = this.db.prepare('SELECT * FROM pet_media WHERE id = ?').get(id) as MediaRow | undefined
    return r ? toMedia(r) : undefined
  }

  listForPet(petId: string): MediaRecord[] {
    return (this.db.prepare('SELECT * FROM pet_media WHERE pet_id = ? ORDER BY created_at').all(petId) as MediaRow[]).map(toMedia)
  }

  findBySha(petId: string, sha256: string): MediaRecord | undefined {
    const r = this.db.prepare('SELECT * FROM pet_media WHERE pet_id = ? AND sha256 = ?').get(petId, sha256) as MediaRow | undefined
    return r ? toMedia(r) : undefined
  }

  update(id: string, patch: Partial<Pick<MediaRecord, 'width' | 'height' | 'durationMs' | 'metaJson'>>): void {
    const cur = this.get(id)
    if (!cur) return
    this.db
      .prepare('UPDATE pet_media SET width = ?, height = ?, duration_ms = ?, meta_json = ? WHERE id = ?')
      .run(
        patch.width ?? cur.width,
        patch.height ?? cur.height,
        patch.durationMs ?? cur.durationMs,
        patch.metaJson !== undefined ? patch.metaJson : cur.metaJson,
        id,
      )
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM pet_media WHERE id = ?').run(id)
  }
}

// ---- poses (cut-outs from photos) ------------------------------------------------------------

export interface PoseRecord {
  id: string
  petId: string
  mediaId: string | null
  label: string | null
  facing: string
  status: 'pending' | 'ready' | 'failed'
  error: string | null
  sourceW: number
  sourceH: number
  cutoutW: number
  cutoutH: number
  softness: number
  edgeShift: number
  keepJson: string | null
  cropJson: string | null
  componentsJson: string | null
  scale: number
  createdAt: string
  updatedAt: string
}

interface PoseRow {
  id: string
  pet_id: string
  media_id: string | null
  label: string | null
  facing: string
  status: PoseRecord['status']
  error: string | null
  source_w: number
  source_h: number
  cutout_w: number
  cutout_h: number
  softness: number
  edge_shift: number
  keep_json: string | null
  crop_json: string | null
  components_json: string | null
  scale: number
  created_at: string
  updated_at: string
}

const toPose = (r: PoseRow): PoseRecord => ({
  id: r.id,
  petId: r.pet_id,
  mediaId: r.media_id,
  label: r.label,
  facing: r.facing,
  status: r.status,
  error: r.error,
  sourceW: r.source_w,
  sourceH: r.source_h,
  cutoutW: r.cutout_w,
  cutoutH: r.cutout_h,
  softness: r.softness,
  edgeShift: r.edge_shift,
  keepJson: r.keep_json,
  cropJson: r.crop_json,
  componentsJson: r.components_json,
  scale: r.scale,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export type PosePatch = Partial<Omit<PoseRecord, 'id' | 'petId' | 'createdAt' | 'updatedAt'>>

const POSE_COLUMNS: Record<keyof PosePatch, string> = {
  mediaId: 'media_id',
  label: 'label',
  facing: 'facing',
  status: 'status',
  error: 'error',
  sourceW: 'source_w',
  sourceH: 'source_h',
  cutoutW: 'cutout_w',
  cutoutH: 'cutout_h',
  softness: 'softness',
  edgeShift: 'edge_shift',
  keepJson: 'keep_json',
  cropJson: 'crop_json',
  componentsJson: 'components_json',
  scale: 'scale',
}

function updateRow(db: DB, table: string, columns: Record<string, string>, id: string, patch: Record<string, unknown>): void {
  const sets: string[] = []
  const values: unknown[] = []
  for (const [key, column] of Object.entries(columns)) {
    if (patch[key] !== undefined) {
      sets.push(`${column} = ?`)
      values.push(typeof patch[key] === 'boolean' ? (patch[key] ? 1 : 0) : patch[key])
    }
  }
  if (!sets.length) return
  sets.push('updated_at = ?')
  values.push(now(), id)
  db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...values)
}

export class PoseRepository {
  constructor(private readonly db: DB) {}

  insert(p: { id: string; petId: string; mediaId: string | null; label?: string | null; facing?: string }): PoseRecord {
    const ts = now()
    this.db
      .prepare('INSERT INTO pet_poses (id, pet_id, media_id, label, facing, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, p.petId, p.mediaId, p.label ?? null, p.facing ?? 'front', 'pending', ts, ts)
    return this.get(p.id) as PoseRecord
  }

  get(id: string): PoseRecord | undefined {
    const r = this.db.prepare('SELECT * FROM pet_poses WHERE id = ?').get(id) as PoseRow | undefined
    return r ? toPose(r) : undefined
  }

  listForPet(petId: string): PoseRecord[] {
    return (this.db.prepare('SELECT * FROM pet_poses WHERE pet_id = ? ORDER BY created_at, id').all(petId) as PoseRow[]).map(toPose)
  }

  update(id: string, patch: PosePatch): PoseRecord {
    updateRow(this.db, 'pet_poses', POSE_COLUMNS, id, patch)
    const p = this.get(id)
    if (!p) throw new Error('Photo not found')
    return p
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM pet_poses WHERE id = ?').run(id)
  }

  /** Jobs that were running when the app closed never finished: mark them failed so they can be retried. */
  failInterrupted(message: string): number {
    return this.db.prepare("UPDATE pet_poses SET status = 'failed', error = ? WHERE status = 'pending'").run(message).changes
  }
}

// ---- animations ------------------------------------------------------------------------------

export interface AnimationRecord {
  id: string
  petId: string
  mediaId: string | null
  name: string
  source: 'video' | 'import' | 'generated'
  status: 'pending' | 'ready' | 'failed'
  approved: boolean
  error: string | null
  paramsJson: string | null
  frameCount: number
  fps: number
  width: number
  height: number
  anchorX: number
  groundY: number
  speed: number
  scale: number
  groundOffset: number
  trimStart: number
  trimEnd: number
  loopMode: 'loop' | 'pingpong' | 'once'
  facing: string
  createdAt: string
  updatedAt: string
}

interface AnimationRow {
  id: string
  pet_id: string
  media_id: string | null
  name: string
  source: AnimationRecord['source']
  status: AnimationRecord['status']
  approved: number
  error: string | null
  params_json: string | null
  frame_count: number
  fps: number
  width: number
  height: number
  anchor_x: number
  ground_y: number
  speed: number
  scale: number
  ground_offset: number
  trim_start: number
  trim_end: number
  loop_mode: AnimationRecord['loopMode']
  facing: string
  created_at: string
  updated_at: string
}

const toAnimation = (r: AnimationRow): AnimationRecord => ({
  id: r.id,
  petId: r.pet_id,
  mediaId: r.media_id,
  name: r.name,
  source: r.source,
  status: r.status,
  approved: r.approved === 1,
  error: r.error,
  paramsJson: r.params_json,
  frameCount: r.frame_count,
  fps: r.fps,
  width: r.width,
  height: r.height,
  anchorX: r.anchor_x,
  groundY: r.ground_y,
  speed: r.speed,
  scale: r.scale,
  groundOffset: r.ground_offset,
  trimStart: r.trim_start,
  trimEnd: r.trim_end,
  loopMode: r.loop_mode,
  facing: r.facing,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export type AnimationPatch = Partial<Omit<AnimationRecord, 'id' | 'petId' | 'createdAt' | 'updatedAt'>>

const ANIMATION_COLUMNS: Record<keyof AnimationPatch, string> = {
  mediaId: 'media_id',
  name: 'name',
  source: 'source',
  status: 'status',
  approved: 'approved',
  error: 'error',
  paramsJson: 'params_json',
  frameCount: 'frame_count',
  fps: 'fps',
  width: 'width',
  height: 'height',
  anchorX: 'anchor_x',
  groundY: 'ground_y',
  speed: 'speed',
  scale: 'scale',
  groundOffset: 'ground_offset',
  trimStart: 'trim_start',
  trimEnd: 'trim_end',
  loopMode: 'loop_mode',
  facing: 'facing',
}

export class AnimationRepository {
  constructor(private readonly db: DB) {}

  insert(a: {
    id: string
    petId: string
    mediaId: string | null
    name: string
    source: AnimationRecord['source']
    approved?: boolean
    paramsJson?: string | null
    facing?: string
  }): AnimationRecord {
    const ts = now()
    this.db
      .prepare(
        `INSERT INTO pet_animations (id, pet_id, media_id, name, source, status, approved, params_json, facing, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
      )
      .run(a.id, a.petId, a.mediaId, a.name, a.source, a.approved === false ? 0 : 1, a.paramsJson ?? null, a.facing ?? 'right', ts, ts)
    return this.get(a.id) as AnimationRecord
  }

  get(id: string): AnimationRecord | undefined {
    const r = this.db.prepare('SELECT * FROM pet_animations WHERE id = ?').get(id) as AnimationRow | undefined
    return r ? toAnimation(r) : undefined
  }

  listForPet(petId: string): AnimationRecord[] {
    return (this.db.prepare('SELECT * FROM pet_animations WHERE pet_id = ? ORDER BY created_at, id').all(petId) as AnimationRow[]).map(
      toAnimation,
    )
  }

  update(id: string, patch: AnimationPatch): AnimationRecord {
    updateRow(this.db, 'pet_animations', ANIMATION_COLUMNS, id, patch as Record<string, unknown>)
    const a = this.get(id)
    if (!a) throw new Error('Animation not found')
    return a
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM pet_animations WHERE id = ?').run(id)
  }

  failInterrupted(message: string): number {
    return this.db.prepare("UPDATE pet_animations SET status = 'failed', error = ? WHERE status = 'pending'").run(message).changes
  }
}

// ---- behaviour assignments -------------------------------------------------------------------

export interface BehaviorRecord {
  behavior: string
  kind: 'pose' | 'animation'
  assetId: string
}

export class BehaviorRepository {
  constructor(private readonly db: DB) {}

  listForPet(petId: string): BehaviorRecord[] {
    return (
      this.db.prepare('SELECT behavior, asset_kind, asset_id FROM pet_behaviors WHERE pet_id = ? ORDER BY behavior').all(petId) as {
        behavior: string
        asset_kind: 'pose' | 'animation'
        asset_id: string
      }[]
    ).map((r) => ({ behavior: r.behavior, kind: r.asset_kind, assetId: r.asset_id }))
  }

  /** Assign one of the pet's own assets to a behaviour (null clears it). */
  assign(petId: string, behavior: string, asset: { kind: 'pose' | 'animation'; id: string } | null): void {
    if (!asset) {
      this.db.prepare('DELETE FROM pet_behaviors WHERE pet_id = ? AND behavior = ?').run(petId, behavior)
      return
    }
    const table = asset.kind === 'pose' ? 'pet_poses' : 'pet_animations'
    const owner = this.db.prepare(`SELECT pet_id FROM ${table} WHERE id = ?`).get(asset.id) as { pet_id: string } | undefined
    if (!owner || owner.pet_id !== petId) throw new Error("That artwork doesn't belong to this pet.")
    this.db
      .prepare(
        `INSERT INTO pet_behaviors (pet_id, behavior, asset_kind, asset_id) VALUES (?, ?, ?, ?)
         ON CONFLICT(pet_id, behavior) DO UPDATE SET asset_kind = excluded.asset_kind, asset_id = excluded.asset_id`,
      )
      .run(petId, behavior, asset.kind, asset.id)
  }
}

/**
 * Copy a pet's rows (profile, placement, media, poses, animations, behaviours) to a new pet,
 * giving every copied row a new id. Ids inside stored file names and JSON are replaced too, so
 * the copy points at its own files (which the caller copies under the new ids first). One transaction.
 * `assetIds` maps every media, pose and animation id of the pet to its new id.
 */
/** Tables holding one pet's own library rows, in the order they must be inserted (media before what refers to it). */
export const PET_ROW_TABLES = ['pets', 'pet_media', 'pet_poses', 'pet_animations', 'pet_behaviors'] as const
export type PetRowTable = (typeof PET_ROW_TABLES)[number]
export type PetRowValue = string | number | null
export type PetRows = Record<PetRowTable, Record<string, PetRowValue>[]>

/** Every library row of one pet (not its placement, care or chats). */
export function readPetRows(db: DB, petId: string): PetRows {
  const rows = {} as PetRows
  for (const table of PET_ROW_TABLES) {
    const where = table === 'pets' ? 'id = ?' : 'pet_id = ?'
    rows[table] = db.prepare(`SELECT * FROM ${table} WHERE ${where}`).all(petId) as Record<string, PetRowValue>[]
  }
  return rows
}

/** Column names of one of the pet tables in this database. */
export function petTableColumns(db: DB, table: PetRowTable): Set<string> {
  return new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name))
}

/**
 * Insert a pet's rows under new ids. Every string value has each old id replaced by its new one, so
 * references between rows (main pose, behaviour assignments, JSON settings) point at the copies. The pet
 * becomes the user's own, with the given name, and starts off the desktop. Runs in one transaction.
 */
export function insertPetRows(db: DB, rows: PetRows, fromId: string, toId: string, name: string, assetIds: ReadonlyMap<string, string>): void {
  const ids = new Map<string, string>([[fromId, toId], ...assetIds])
  const remap = (v: PetRowValue): PetRowValue => {
    if (typeof v !== 'string') return v
    let out = v
    for (const [a, b] of ids) if (out.includes(a)) out = out.split(a).join(b)
    return out
  }
  db.transaction(() => {
    const t = new Date().toISOString()
    for (const table of PET_ROW_TABLES) {
      const columns = petTableColumns(db, table)
      for (const original of rows[table]) {
        const row = { ...original }
        if (table === 'pets') Object.assign(row, { name, origin: 'user', builtin_key: null, created_at: t, updated_at: t })
        const cols = Object.keys(row)
        for (const c of cols) if (!columns.has(c)) throw new Error(`Unknown column ${table}.${c}`)
        db.prepare(`INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(
          ...cols.map((c) => remap(row[c] ?? null)),
        )
      }
    }
    db.prepare('INSERT INTO pet_placement (pet_id, is_active, is_hidden, updated_at) VALUES (?, 0, 0, ?)').run(toId, t)
  })()
}

export function duplicatePetRows(db: DB, fromId: string, toId: string, name: string, assetIds: ReadonlyMap<string, string>): void {
  insertPetRows(db, readPetRows(db, fromId), fromId, toId, name, assetIds)
}
