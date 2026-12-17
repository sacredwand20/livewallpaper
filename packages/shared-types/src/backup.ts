import { z } from 'zod'

/** A single pet with its photos, cut-outs, animations, sounds and settings. */
export const PET_PACKAGE_EXTENSION = 'mypet'
/** Everything: the library database, every pet's files, wallpapers and the AI workflow. */
export const BACKUP_EXTENSION = 'mypetbackup'

export const PET_PACKAGE_MANIFEST = 'mypet-package.json'
export const BACKUP_MANIFEST = 'mypet-backup.json'

export const ArchiveFileSchema = z
  .object({ path: z.string().min(1).max(512), bytes: z.number().int().min(0), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
  .strict()

const RowValue = z.union([z.string().max(1_000_000), z.number().finite(), z.null()])
const Row = z.record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), RowValue)

export const PetPackageManifestSchema = z
  .object({
    format: z.literal('mypet-pet'),
    formatVersion: z.literal(1),
    appVersion: z.string().max(40),
    schemaVersion: z.number().int().min(1),
    exportedAt: z.string().max(40),
    petId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
    name: z.string().min(1).max(60),
    rows: z
      .object({
        pets: z.array(Row).length(1),
        pet_media: z.array(Row).max(5000),
        pet_poses: z.array(Row).max(5000),
        pet_animations: z.array(Row).max(5000),
        pet_behaviors: z.array(Row).max(200),
      })
      .strict(),
    files: z.array(ArchiveFileSchema).max(100_000),
  })
  .strict()
export type PetPackageManifest = z.infer<typeof PetPackageManifestSchema>

export const BackupManifestSchema = z
  .object({
    format: z.literal('mypet-backup'),
    formatVersion: z.literal(1),
    appVersion: z.string().max(40),
    schemaVersion: z.number().int().min(1),
    createdAt: z.string().max(40),
    petCount: z.number().int().min(0),
    files: z.array(ArchiveFileSchema).max(1_000_000),
  })
  .strict()
export type BackupManifest = z.infer<typeof BackupManifestSchema>

export interface ExportResult {
  /** Where it was saved (shown to the user; never logged). Null when the user cancelled. */
  file: string | null
  bytes: number
  files: number
}

export type PetImportResult =
  | { status: 'cancelled' }
  | { status: 'imported'; petId: string; name: string }
  /** The same pet (or one with exactly the same photos and videos) is already in the library. Nothing was added. */
  | { status: 'duplicate'; existingName: string; packageName: string }

export type RestoreCheck =
  | { status: 'cancelled' }
  | { status: 'ready'; createdAt: string; appVersion: string; petCount: number; bytes: number }

export interface BackupStatus {
  /** After a restore: where the data that was replaced is kept. */
  restoredKeptAt: string | null
  restoreStaged: boolean
}
