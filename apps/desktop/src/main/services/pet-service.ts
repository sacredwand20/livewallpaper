import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { PetRepository, type PetRecord } from '@mypet/database'
import { APP_CONFIG, type PetSummary, type Size } from '@mypet/shared-types'
import type { BuiltinPet } from '../builtin-pets'

export interface PetVisual {
  pet: PetRecord
  imageUrl: string
  imageSize: Size
}

/**
 * Pet library. In milestone 1A only the bundled sample pet has artwork; creating pets from the
 * user's own photos arrives in 1B and will add user-owned visuals here.
 */
export class PetService {
  readonly pets: PetRepository
  private readonly builtins: Map<string, BuiltinPet>

  constructor(db: Database.Database, builtins: BuiltinPet[]) {
    this.pets = new PetRepository(db)
    this.builtins = new Map(builtins.map((b) => [b.manifest.key, b]))
  }

  /** Make sure each bundled sample pet has a library entry. Never activates it. */
  seedBuiltins(): void {
    for (const b of this.builtins.values()) {
      if (!this.pets.getByBuiltinKey(b.manifest.key)) {
        this.pets.insert({
          id: randomUUID(),
          name: b.manifest.name,
          species: b.manifest.species,
          origin: 'builtin',
          builtinKey: b.manifest.key,
          notes: b.manifest.note,
        })
      }
    }
  }

  list(): PetSummary[] {
    return this.pets
      .list()
      .map((p) => this.summarize(p))
      .filter((p): p is PetSummary => p !== null)
  }

  get(id: string): PetRecord | undefined {
    return this.pets.get(id)
  }

  /** Artwork for a pet, or null if it has none yet (or its bundled files are missing). */
  visual(id: string): PetVisual | null {
    const pet = this.pets.get(id)
    if (!pet) return null
    if (pet.origin === 'builtin' && pet.builtinKey) {
      const b = this.builtins.get(pet.builtinKey)
      if (!b) return null
      return {
        pet,
        imageUrl: `${APP_CONFIG.assetProtocol}://builtin/${b.manifest.key}/${b.manifest.image}`,
        imageSize: b.imageSize,
      }
    }
    return null
  }

  /** The pet currently chosen for the desktop, if it can be shown. */
  activeVisual(): PetVisual | null {
    const active = this.pets.getActive()
    return active ? this.visual(active.id) : null
  }

  activate(id: string): PetRecord {
    if (!this.visual(id)) throw new Error('This pet has no artwork to show yet.')
    this.pets.setActive(id)
    return this.pets.get(id) as PetRecord
  }

  deactivateAll(): void {
    this.pets.setActive(null)
  }

  private summarize(p: PetRecord): PetSummary | null {
    const v = this.visual(p.id)
    if (!v) return null
    return {
      id: p.id,
      name: p.name,
      species: p.species,
      origin: p.origin,
      isActive: p.isActive,
      previewUrl: v.imageUrl,
      note: p.notes,
      createdAt: p.createdAt,
    }
  }
}
