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
  createdAt: string
  updatedAt: string
  isActive: boolean
}

export interface NewPet {
  id: string
  name: string
  species: string
  origin: PetOrigin
  builtinKey?: string | null
  notes?: string | null
}

interface PetRow {
  id: string
  name: string
  species: string
  origin: PetOrigin
  builtin_key: string | null
  notes: string | null
  created_at: string
  updated_at: string
  is_active: number | null
}

const PET_SELECT = `
  SELECT p.id, p.name, p.species, p.origin, p.builtin_key, p.notes, p.created_at, p.updated_at,
         COALESCE(pl.is_active, 0) AS is_active
  FROM pets p LEFT JOIN pet_placement pl ON pl.pet_id = p.id`

function toPet(row: PetRow): PetRecord {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    origin: row.origin,
    builtinKey: row.builtin_key,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isActive: row.is_active === 1,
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
        'INSERT INTO pets (id, name, species, origin, builtin_key, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(pet.id, pet.name, pet.species, pet.origin, pet.builtinKey ?? null, pet.notes ?? null, ts, ts)
    return this.get(pet.id) as PetRecord
  }

  getActive(): PetRecord | undefined {
    const row = this.db.prepare(`${PET_SELECT} WHERE pl.is_active = 1 ORDER BY pl.updated_at DESC LIMIT 1`).get() as
      | PetRow
      | undefined
    return row ? toPet(row) : undefined
  }

  /** Phase 1 shows one pet at a time: activating a pet deactivates the others. */
  setActive(id: string | null): void {
    this.db.transaction(() => {
      this.db.prepare('UPDATE pet_placement SET is_active = 0, updated_at = ? WHERE is_active = 1').run(now())
      if (id) {
        if (!this.get(id)) throw new Error('Pet not found')
        new PlacementRepository(this.db).ensure(id)
        this.db.prepare('UPDATE pet_placement SET is_active = 1, updated_at = ? WHERE pet_id = ?').run(now(), id)
      }
    })()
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
