import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { readPngSize } from '@mypet/desktop-overlay'
import type { Size } from '@mypet/shared-types'

/** pet.json shipped next to each bundled sample pet. */
export const BuiltinManifestSchema = z
  .object({
    key: z.string().regex(/^[a-z0-9-]{1,40}$/),
    name: z.string().min(1).max(60),
    species: z.string().min(1).max(40),
    image: z.string().regex(/^[A-Za-z0-9_-]{1,60}\.png$/),
    note: z.string().max(200),
    credit: z.string().max(300),
    license: z.string().max(100),
    sourceUrl: z.url().optional(),
  })
  .strict()
export type BuiltinManifest = z.infer<typeof BuiltinManifestSchema>

export interface BuiltinPet {
  manifest: BuiltinManifest
  imageFile: string
  imageSize: Size
}

/** Read every valid sample pet from the bundled folder. Invalid entries are reported, not fatal. */
export function loadBuiltinPets(dir: string, onError: (dir: string, err: unknown) => void): BuiltinPet[] {
  if (!existsSync(dir)) return []
  const out: BuiltinPet[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const petDir = join(dir, entry.name)
    try {
      const manifest = BuiltinManifestSchema.parse(JSON.parse(readFileSync(join(petDir, 'pet.json'), 'utf8')))
      if (manifest.key !== entry.name) throw new Error(`Folder name must match key "${manifest.key}"`)
      const imageFile = join(petDir, manifest.image)
      const imageSize = readPngSize(readFileSync(imageFile))
      if (!imageSize) throw new Error(`${manifest.image} is not a valid PNG`)
      out.push({ manifest, imageFile, imageSize })
    } catch (err) {
      onError(petDir, err)
    }
  }
  return out
}
