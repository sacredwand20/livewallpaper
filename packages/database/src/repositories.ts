import type BetterSqlite3 from 'better-sqlite3'
import {
  DEFAULT_SETTINGS,
  PET_OPACITY_MAX,
  PET_OPACITY_MIN,
  PET_SCALE_MAX,
  PET_SCALE_MIN,
  SETTINGS_SECTIONS,
  applySettingsPatch,
  parseStoredSection,
  type PetOrigin,
  type PetPlacement,
  type Settings,
  type SettingsPatch,
} from '@mypet/shared-types'

type DB = BetterSqlite3.Database

const now = (): string => new Date().toISOString()
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export class SettingsRepository {
  constructor(private readonly db: DB) {}

  getAll(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    const stored = new Map(rows.map((r) => [r.key, r.value]))
    const out = { ...DEFAULT_SETTINGS } as Settings
    for (const section of SETTINGS_SECTIONS) {
      let raw: unknown
      try {
        const text = stored.get(section)
        raw = text === undefined ? undefined : JSON.parse(text)
      } catch {
        raw = undefined
      }
      ;(out as Record<string, unknown>)[section] = parseStoredSection(section, raw)
    }
    return out
  }

  update(patch: SettingsPatch): Settings {
    const next = applySettingsPatch(this.getAll(), patch)
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    )
    this.db.transaction(() => {
      for (const section of SETTINGS_SECTIONS) {
        if (patch[section]) upsert.run(section, JSON.stringify(next[section]), now())
      }
    })()
    return next
  }
}

export interface PetRecord {
  id: string
  name: string
  species: string
  origin: PetOrigin
  builtinKey: string | null
  notes: string | null
  breed: string | null
  sex: string | null
  birthday: string | null
  ageNote: string | null
  personality: string
  activityLevel: number
  restingSpot: string
  behaviorJson: string | null
  routineJson: string | null
  mainPoseId: string | null
  profilePoseId: string | null
  createdAt: string
  updatedAt: string
  isActive: boolean
  isHidden: boolean
}

export interface NewPet {
  id: string
  name: string
  species: string
  origin: PetOrigin
  builtinKey?: string | null
  notes?: string | null
  breed?: string | null
  sex?: string | null
  birthday?: string | null
  ageNote?: string | null
  personality?: string
  activityLevel?: number
  restingSpot?: string
}

/** Columns a profile edit may change. */
export interface PetPatch {
  name?: string
  species?: string
  breed?: string | null
  sex?: string | null
  birthday?: string | null
  ageNote?: string | null
  personality?: string
  activityLevel?: number
  restingSpot?: string
  notes?: string | null
  behaviorJson?: string | null
  routineJson?: string | null
  mainPoseId?: string | null
  profilePoseId?: string | null
}

const PATCH_COLUMNS: Record<keyof PetPatch, string> = {
  name: 'name',
  species: 'species',
  breed: 'breed',
  sex: 'sex',
  birthday: 'birthday',
  ageNote: 'age_note',
  personality: 'personality',
  activityLevel: 'activity_level',
  restingSpot: 'resting_spot',
  notes: 'notes',
  behaviorJson: 'behavior_json',
  routineJson: 'routine_json',
  mainPoseId: 'main_pose_id',
  profilePoseId: 'profile_pose_id',
}

interface PetRow {
  id: string
  name: string
  species: string
  origin: PetOrigin
  builtin_key: string | null
  notes: string | null
  breed: string | null
  sex: string | null
  birthday: string | null
  age_note: string | null
  personality: string
  activity_level: number
  resting_spot: string
  behavior_json: string | null
  routine_json: string | null
  main_pose_id: string | null
  profile_pose_id: string | null
  created_at: string
  updated_at: string
  is_active: number | null
  is_hidden: number | null
}

const PET_SELECT = `
  SELECT p.*, COALESCE(pl.is_active, 0) AS is_active, COALESCE(pl.is_hidden, 0) AS is_hidden
  FROM pets p LEFT JOIN pet_placement pl ON pl.pet_id = p.id`

function toPet(row: PetRow): PetRecord {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    origin: row.origin,
    builtinKey: row.builtin_key,
    notes: row.notes,
    breed: row.breed,
    sex: row.sex,
    birthday: row.birthday,
    ageNote: row.age_note,
    personality: row.personality,
    activityLevel: row.activity_level,
    restingSpot: row.resting_spot,
    behaviorJson: row.behavior_json,
    routineJson: row.routine_json,
    mainPoseId: row.main_pose_id,
    profilePoseId: row.profile_pose_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isActive: row.is_active === 1,
    isHidden: row.is_hidden === 1,
  }
}

export class PetRepository {
  constructor(private readonly db: DB) {}

  list(): PetRecord[] {
    const rows = this.db.prepare(`${PET_SELECT} ORDER BY p.origin = 'builtin', p.created_at`).all() as PetRow[]
    return rows.map(toPet)
  }

  get(id: string): PetRecord | undefined {
    const row = this.db.prepare(`${PET_SELECT} WHERE p.id = ?`).get(id) as PetRow | undefined
    return row ? toPet(row) : undefined
  }

  getByBuiltinKey(key: string): PetRecord | undefined {
    const row = this.db.prepare(`${PET_SELECT} WHERE p.builtin_key = ?`).get(key) as PetRow | undefined
    return row ? toPet(row) : undefined
  }

  insert(pet: NewPet): PetRecord {
    const ts = now()
    this.db
      .prepare(
        `INSERT INTO pets (id, name, species, origin, builtin_key, notes, breed, sex, birthday, age_note,
           personality, activity_level, resting_spot, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        pet.id,
        pet.name,
        pet.species,
        pet.origin,
        pet.builtinKey ?? null,
        pet.notes ?? null,
        pet.breed ?? null,
        pet.sex ?? null,
        pet.birthday ?? null,
        pet.ageNote ?? null,
        pet.personality ?? 'calm',
        pet.activityLevel ?? 3,
        pet.restingSpot ?? 'taskbar',
        ts,
        ts,
      )
    return this.get(pet.id) as PetRecord
  }

  update(id: string, patch: PetPatch): PetRecord {
    const sets: string[] = []
    const values: unknown[] = []
    for (const [key, column] of Object.entries(PATCH_COLUMNS) as [keyof PetPatch, string][]) {
      if (patch[key] !== undefined) {
        sets.push(`${column} = ?`)
        values.push(patch[key])
      }
    }
    if (sets.length) {
      sets.push('updated_at = ?')
      values.push(now(), id)
      const info = this.db.prepare(`UPDATE pets SET ${sets.join(', ')} WHERE id = ?`).run(...values)
      if (info.changes === 0) throw new Error('Pet not found')
    }
    const pet = this.get(id)
    if (!pet) throw new Error('Pet not found')
    return pet
  }

  delete(id: string): void {
    this.db.prepare('DELETE FROM pets WHERE id = ?').run(id)
  }

  /** Pets shown on the desktop, oldest activation first. */
  listActive(): PetRecord[] {
    const rows = this.db.prepare(`${PET_SELECT} WHERE pl.is_active = 1 ORDER BY pl.activated_at, p.created_at`).all() as PetRow[]
    return rows.map(toPet)
  }

  /** The most recently activated pet, if any. */
  getActive(): PetRecord | undefined {
    const rows = this.listActive()
    return rows[rows.length - 1]
  }

  /** Put a pet on the desktop or take it off. Several pets can be active at once. */
  setActive(id: string, active: boolean): void {
    if (!this.get(id)) throw new Error('Pet not found')
    new PlacementRepository(this.db).ensure(id)
    this.db
      .prepare('UPDATE pet_placement SET is_active = ?, is_hidden = 0, activated_at = ?, updated_at = ? WHERE pet_id = ?')
      .run(active ? 1 : 0, active ? now() : null, now(), id)
  }

  /** Keep a pet active but temporarily hidden from the desktop. */
  setHidden(id: string, hidden: boolean): void {
    new PlacementRepository(this.db).ensure(id)
    this.db.prepare('UPDATE pet_placement SET is_hidden = ?, updated_at = ? WHERE pet_id = ?').run(hidden ? 1 : 0, now(), id)
  }

  deactivateAll(): void {
    this.db.prepare('UPDATE pet_placement SET is_active = 0, updated_at = ? WHERE is_active = 1').run(now())
  }
}

interface PlacementRow {
  pet_id: string
  display_key: string | null
  x_norm: number
  y_norm: number
  scale: number
  opacity: number
}

export interface PlacementPatch {
  displayKey?: string | null
  xNorm?: number
  yNorm?: number
  scale?: number
  opacity?: number
}

export class PlacementRepository {
  constructor(private readonly db: DB) {}

  ensure(petId: string): void {
    this.db
      .prepare('INSERT INTO pet_placement (pet_id, updated_at) VALUES (?, ?) ON CONFLICT(pet_id) DO NOTHING')
      .run(petId, now())
  }

  get(petId: string): PetPlacement {
    this.ensure(petId)
    const row = this.db
      .prepare('SELECT pet_id, display_key, x_norm, y_norm, scale, opacity FROM pet_placement WHERE pet_id = ?')
      .get(petId) as PlacementRow
    return {
      petId: row.pet_id,
      displayKey: row.display_key,
      xNorm: row.x_norm,
      yNorm: row.y_norm,
      scale: row.scale,
      opacity: row.opacity,
    }
  }

  update(petId: string, patch: PlacementPatch): PetPlacement {
    const current = this.get(petId)
    const next: PetPlacement = {
      petId,
      displayKey: patch.displayKey === undefined ? current.displayKey : patch.displayKey,
      xNorm: clamp(patch.xNorm ?? current.xNorm, 0, 1),
      yNorm: clamp(patch.yNorm ?? current.yNorm, 0, 1),
      scale: clamp(patch.scale ?? current.scale, PET_SCALE_MIN, PET_SCALE_MAX),
      opacity: clamp(patch.opacity ?? current.opacity, PET_OPACITY_MIN, PET_OPACITY_MAX),
    }
    this.db
      .prepare(
        'UPDATE pet_placement SET display_key = ?, x_norm = ?, y_norm = ?, scale = ?, opacity = ?, updated_at = ? WHERE pet_id = ?',
      )
      .run(next.displayKey, next.xNorm, next.yNorm, next.scale, next.opacity, now(), petId)
    return next
  }

  /** Forget the saved position (size and opacity are kept). */
  resetPosition(petId: string, xNorm: number, yNorm: number): PetPlacement {
    return this.update(petId, { displayKey: null, xNorm, yNorm })
  }
}
