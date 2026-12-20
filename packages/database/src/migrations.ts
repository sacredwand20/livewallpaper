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
  {
    version: 2,
    name: 'personalised pets: profiles, media, poses, animations, behaviours, several pets',
    sql: `
      ALTER TABLE pets ADD COLUMN resting_spot TEXT NOT NULL DEFAULT 'taskbar';
      ALTER TABLE pets ADD COLUMN behavior_json TEXT;
      ALTER TABLE pets ADD COLUMN routine_json TEXT;
      ALTER TABLE pets ADD COLUMN main_pose_id TEXT;
      ALTER TABLE pets ADD COLUMN profile_pose_id TEXT;

      ALTER TABLE pet_placement ADD COLUMN is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1));
      ALTER TABLE pet_placement ADD COLUMN activated_at TEXT;
      UPDATE pet_placement SET activated_at = updated_at WHERE is_active = 1;

      -- Originals the user imported. Files live in the pet's folder; only paths are stored here.
      CREATE TABLE pet_media (
        id            TEXT PRIMARY KEY,
        pet_id        TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        kind          TEXT NOT NULL CHECK (kind IN ('photo', 'video', 'animation', 'sound')),
        original_name TEXT NOT NULL,
        stored_file   TEXT NOT NULL,
        sha256        TEXT NOT NULL,
        bytes         INTEGER NOT NULL CHECK (bytes >= 0),
        width         INTEGER,
        height        INTEGER,
        duration_ms   INTEGER,
        created_at    TEXT NOT NULL
      );
      CREATE INDEX pet_media_pet ON pet_media(pet_id);

      -- A cut-out made from one photo.
      CREATE TABLE pet_poses (
        id              TEXT PRIMARY KEY,
        pet_id          TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        media_id        TEXT REFERENCES pet_media(id) ON DELETE SET NULL,
        label           TEXT,
        facing          TEXT NOT NULL DEFAULT 'front' CHECK (facing IN ('left', 'right', 'front')),
        status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
        error           TEXT,
        source_w        INTEGER NOT NULL DEFAULT 0,
        source_h        INTEGER NOT NULL DEFAULT 0,
        cutout_w        INTEGER NOT NULL DEFAULT 0,
        cutout_h        INTEGER NOT NULL DEFAULT 0,
        softness        REAL NOT NULL DEFAULT 1 CHECK (softness BETWEEN 0 AND 20),
        edge_shift      REAL NOT NULL DEFAULT 0 CHECK (edge_shift BETWEEN -20 AND 20),
        keep_json       TEXT,
        crop_json       TEXT,
        components_json TEXT,
        scale           REAL NOT NULL DEFAULT 1 CHECK (scale BETWEEN 0.2 AND 5),
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL
      );
      CREATE INDEX pet_poses_pet ON pet_poses(pet_id);

      -- A frame animation (from a video, an import, or an approved AI generation).
      CREATE TABLE pet_animations (
        id            TEXT PRIMARY KEY,
        pet_id        TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        media_id      TEXT REFERENCES pet_media(id) ON DELETE SET NULL,
        name          TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
        source        TEXT NOT NULL CHECK (source IN ('video', 'import', 'generated')),
        status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'failed')),
        approved      INTEGER NOT NULL DEFAULT 1 CHECK (approved IN (0, 1)),
        error         TEXT,
        params_json   TEXT,
        frame_count   INTEGER NOT NULL DEFAULT 0,
        fps           REAL NOT NULL DEFAULT 12 CHECK (fps > 0 AND fps <= 60),
        width         INTEGER NOT NULL DEFAULT 0,
        height        INTEGER NOT NULL DEFAULT 0,
        anchor_x      REAL NOT NULL DEFAULT 0,
        ground_y      REAL NOT NULL DEFAULT 0,
        speed         REAL NOT NULL DEFAULT 1 CHECK (speed BETWEEN 0.1 AND 4),
        scale         REAL NOT NULL DEFAULT 1 CHECK (scale BETWEEN 0.2 AND 5),
        ground_offset REAL NOT NULL DEFAULT 0 CHECK (ground_offset BETWEEN -200 AND 200),
        trim_start    INTEGER NOT NULL DEFAULT 0 CHECK (trim_start >= 0),
        trim_end      INTEGER NOT NULL DEFAULT 0 CHECK (trim_end >= 0),
        loop_mode     TEXT NOT NULL DEFAULT 'loop' CHECK (loop_mode IN ('loop', 'pingpong', 'once')),
        facing        TEXT NOT NULL DEFAULT 'right' CHECK (facing IN ('left', 'right', 'front')),
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );
      CREATE INDEX pet_animations_pet ON pet_animations(pet_id);

      -- Which of the pet's own poses or animations is used for each behaviour.
      CREATE TABLE pet_behaviors (
        pet_id     TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        behavior   TEXT NOT NULL,
        asset_kind TEXT NOT NULL CHECK (asset_kind IN ('pose', 'animation')),
        asset_id   TEXT NOT NULL,
        PRIMARY KEY (pet_id, behavior)
      );
      CREATE TRIGGER pet_poses_unassign AFTER DELETE ON pet_poses BEGIN
        DELETE FROM pet_behaviors WHERE asset_kind = 'pose' AND asset_id = OLD.id;
        UPDATE pets SET main_pose_id = NULL WHERE main_pose_id = OLD.id;
        UPDATE pets SET profile_pose_id = NULL WHERE profile_pose_id = OLD.id;
      END;
      CREATE TRIGGER pet_animations_unassign AFTER DELETE ON pet_animations BEGIN
        DELETE FROM pet_behaviors WHERE asset_kind = 'animation' AND asset_id = OLD.id;
      END;
    `,
  },
  {
    version: 3,
    name: 'details worked out for imported videos (frame rate, preview images)',
    sql: `
      ALTER TABLE pet_media ADD COLUMN meta_json TEXT;
    `,
  },
  {
    version: 4,
    name: 'live wallpapers: profiles, which display shows which, saved app state',
    sql: `
      CREATE TABLE wallpaper_profiles (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
        kind        TEXT NOT NULL CHECK (kind IN ('environment', 'image', 'video', 'color')),
        environment TEXT,
        file_name   TEXT,
        file_sha256 TEXT,
        animated    INTEGER NOT NULL DEFAULT 0 CHECK (animated IN (0, 1)),
        color       TEXT NOT NULL DEFAULT '#2f3b52',
        fit         TEXT NOT NULL DEFAULT 'cover' CHECK (fit IN ('cover', 'contain')),
        pets_json   TEXT NOT NULL DEFAULT '[]',
        pet_scale   REAL NOT NULL DEFAULT 1 CHECK (pet_scale BETWEEN 0.5 AND 2),
        created_at  TEXT NOT NULL,
        updated_at  TEXT NOT NULL
      );
      CREATE TABLE wallpaper_displays (
        display_key TEXT PRIMARY KEY,
        profile_id  TEXT NOT NULL REFERENCES wallpaper_profiles(id) ON DELETE CASCADE
      );
      -- Small facts the app must remember, such as the Windows wallpaper before MyPet changed it.
      CREATE TABLE app_state (
        key        TEXT PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 5,
    name: 'reminders and tasks',
    sql: `
      CREATE TABLE reminders (
        id             TEXT PRIMARY KEY,
        kind           TEXT NOT NULL CHECK (kind IN ('break', 'water', 'stretch', 'bedtime', 'custom')),
        text           TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 200),
        schedule_json  TEXT NOT NULL,
        enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
        pet_id         TEXT REFERENCES pets(id) ON DELETE SET NULL,
        last_shown_at  TEXT,
        snoozed_until  TEXT,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE TABLE tasks (
        id            TEXT PRIMARY KEY,
        title         TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
        due_at        TEXT,
        done          INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
        done_at       TEXT,
        notified      INTEGER NOT NULL DEFAULT 0 CHECK (notified IN (0, 1)),
        snoozed_until TEXT,
        created_at    TEXT NOT NULL
      );
    `,
  },
  {
    version: 6,
    name: 'optional pet care',
    sql: `
      CREATE TABLE pet_care (
        pet_id      TEXT PRIMARY KEY REFERENCES pets(id) ON DELETE CASCADE,
        stats_json  TEXT NOT NULL,
        last_ask_at TEXT,
        updated_at  TEXT NOT NULL
      );
    `,
  },
  {
    version: 7,
    name: 'companion chat history and memory notes',
    sql: `
      CREATE TABLE chat_messages (
        id          TEXT PRIMARY KEY,
        pet_id      TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        role        TEXT NOT NULL CHECK (role IN ('user', 'pet')),
        text        TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 20000),
        provider    TEXT CHECK (provider IS NULL OR provider IN ('anthropic', 'openai', 'ollama')),
        model       TEXT,
        created_at  TEXT NOT NULL
      );
      CREATE INDEX chat_messages_pet ON chat_messages (pet_id, created_at);
      CREATE TABLE chat_memory (
        id          TEXT PRIMARY KEY,
        text        TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 200),
        created_at  TEXT NOT NULL
      );
    `,
  },
  {
    version: 8,
    name: 'activity history',
    sql: `
      CREATE TABLE activity_log (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        kind     TEXT NOT NULL CHECK (kind IN ('interaction', 'fed', 'water', 'play', 'rest', 'focus', 'reminder', 'task')),
        pet_id   TEXT REFERENCES pets(id) ON DELETE SET NULL,
        detail   TEXT CHECK (detail IS NULL OR length(detail) <= 40),
        minutes  INTEGER CHECK (minutes IS NULL OR minutes BETWEEN 0 AND 1440),
        count    INTEGER NOT NULL DEFAULT 1 CHECK (count >= 1),
        at       TEXT NOT NULL
      );
      CREATE INDEX activity_log_at ON activity_log (at);
    `,
  },
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0)
