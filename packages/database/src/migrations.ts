export interface Migration {
  version: number
  name: string
  sql: string
}

/**
 * Ordered schema migrations. Never edit a migration that has shipped: add a new one.
 * The schema version is stored in SQLite's PRAGMA user_version.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'core tables: pets, placement, settings',
    sql: `
      CREATE TABLE pets (
        id             TEXT PRIMARY KEY,
        name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
        species        TEXT NOT NULL DEFAULT 'cat',
        breed          TEXT,
        sex            TEXT,
        birthday       TEXT,
        age_note       TEXT,
        personality    TEXT NOT NULL DEFAULT 'calm',
        activity_level INTEGER NOT NULL DEFAULT 3 CHECK (activity_level BETWEEN 1 AND 5),
        visual_style   TEXT NOT NULL DEFAULT 'photo',
        origin         TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'builtin')),
        builtin_key    TEXT UNIQUE,
        notes          TEXT,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );

      CREATE TABLE pet_placement (
        pet_id      TEXT PRIMARY KEY REFERENCES pets(id) ON DELETE CASCADE,
        is_active   INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
        display_key TEXT,
        x_norm      REAL NOT NULL DEFAULT 0.82 CHECK (x_norm BETWEEN 0 AND 1),
        y_norm      REAL NOT NULL DEFAULT 1 CHECK (y_norm BETWEEN 0 AND 1),
        scale       REAL NOT NULL DEFAULT 1 CHECK (scale BETWEEN 0.25 AND 3),
        opacity     REAL NOT NULL DEFAULT 1 CHECK (opacity BETWEEN 0.2 AND 1),
        updated_at  TEXT NOT NULL
      );

      CREATE TABLE settings (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0)
