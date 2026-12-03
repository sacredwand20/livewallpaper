import type Database from 'better-sqlite3'
import { SettingsRepository } from '@mypet/database'
import { SettingsPatchSchema, type Settings, type SettingsPatch } from '@mypet/shared-types'

type Listener = (next: Settings, prev: Settings) => void

/** Persistent preferences with change notifications. */
export class SettingsService {
  private readonly repo: SettingsRepository
  private current: Settings
  private readonly listeners = new Set<Listener>()

  constructor(db: Database.Database) {
    this.repo = new SettingsRepository(db)
    this.current = this.repo.getAll()
  }

  get(): Settings {
    return this.current
  }

  /** Validate and apply a patch. Throws on invalid input; nothing is saved in that case. */
  update(patch: unknown): Settings {
    const parsed: SettingsPatch = SettingsPatchSchema.parse(patch)
    const prev = this.current
    this.current = this.repo.update(parsed)
    for (const l of this.listeners) l(this.current, prev)
    return this.current
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
