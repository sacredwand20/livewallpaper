import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, open, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type Database from 'better-sqlite3'
import { AppStateRepository, WallpaperRepository, type WallpaperRow } from '@mypet/database'
import {
  APP_CONFIG,
  ENVIRONMENTS,
  MAX_WALLPAPER_FILE_BYTES,
  MAX_WALLPAPER_PETS,
  WALLPAPER_IMAGE_TYPES,
  WALLPAPER_VIDEO_TYPES,
  type WallpaperCreate,
  type WallpaperPatch,
  type WallpaperProfile,
} from '@mypet/shared-types'

/** The Windows wallpaper settings saved before MyPet changed them. */
export interface SavedWindowsWallpaper {
  path: string
  style: string
  tile: string
  savedAt: string
}

const ORIGINAL_KEY = 'windows-wallpaper-original'
const CHANGED_KEY = 'windows-wallpaper-changed'

type FileKind = 'image' | 'video'

/** What a file really is, from its first bytes (the extension alone isn't trusted). */
export function sniffWallpaper(head: Buffer): { kind: FileKind; animated: boolean } | null {
  const ascii = (from: number, to: number): string => head.subarray(from, to).toString('latin1')
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'image', animated: false }
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    // An animated PNG has its animation control chunk before the image data.
    const acTL = head.indexOf('acTL', 8, 'latin1')
    const idat = head.indexOf('IDAT', 8, 'latin1')
    return { kind: 'image', animated: acTL > 0 && (idat < 0 || acTL < idat) }
  }
  if (ascii(0, 4) === 'GIF8') return { kind: 'image', animated: true }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { kind: 'image', animated: head.indexOf('ANIM', 12, 'latin1') > 0 }
  if (ascii(4, 8) === 'ftyp') return { kind: 'video', animated: true }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return { kind: 'video', animated: true }
  return null
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Live wallpaper profiles, and copies of the pictures and videos they use. */
export class WallpaperService {
  readonly repo: WallpaperRepository
  readonly state: AppStateRepository

  constructor(
    db: Database.Database,
    private readonly dir: string,
  ) {
    this.repo = new WallpaperRepository(db)
    this.state = new AppStateRepository(db)
  }

  list(): WallpaperProfile[] {
    return this.repo.list().map((r) => this.toProfile(r))
  }

  get(id: string): WallpaperProfile | null {
    const r = this.repo.get(id)
    return r ? this.toProfile(r) : null
  }

  require(id: string): WallpaperRow {
    const r = this.repo.get(id)
    if (!r) throw new Error('That wallpaper no longer exists.')
    return r
  }

  /** The full path of a wallpaper's picture (for setting it as the Windows wallpaper). */
  filePath(r: WallpaperRow): string | null {
    return r.fileName ? join(this.dir, r.fileName) : null
  }

  toProfile(r: WallpaperRow): WallpaperProfile {
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      environment: r.environment,
      fileUrl: r.fileName ? `${APP_CONFIG.assetProtocol}://wallpapers/${r.fileName}` : null,
      fileName: r.fileName,
      animated: r.animated,
      color: r.color,
      fit: r.fit,
      petIds: r.petIds,
      petScale: r.petScale,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }
  }

  create(input: WallpaperCreate, petIds: string[] = []): WallpaperProfile {
    const environment = input.kind === 'environment' ? (input.environment ?? 'meadow') : null
    return this.toProfile(this.repo.create({ name: input.name, kind: input.kind, environment, color: input.color, petIds: petIds.slice(0, MAX_WALLPAPER_PETS) }))
  }

  /** Make sure there is at least one wallpaper to choose (a built-in scene). */
  ensureDefault(petIds: string[]): WallpaperProfile {
    const first = this.repo.list()[0]
    if (first) return this.toProfile(first)
    return this.create({ name: ENVIRONMENTS[0].name, kind: 'environment', environment: 'meadow' }, petIds)
  }

  update(id: string, patch: WallpaperPatch): WallpaperProfile {
    const cur = this.require(id)
    if (patch.environment && cur.kind !== 'environment') throw new Error('Only scenes have an environment.')
    return this.toProfile(this.repo.update(id, patch))
  }

  /**
   * Use a picture or video as a wallpaper. It's copied into the app's data folder (the original
   * is never changed or moved), and the same file chosen twice is only kept once.
   */
  async importFile(path: string): Promise<{ profile: WallpaperProfile; duplicate: boolean }> {
    const ext = extname(path).toLowerCase()
    const isImage = (WALLPAPER_IMAGE_TYPES as readonly string[]).includes(ext)
    const isVideo = (WALLPAPER_VIDEO_TYPES as readonly string[]).includes(ext)
    if (!isImage && !isVideo) throw new Error('Choose a JPEG, PNG, WebP or GIF picture, or an MP4 or WebM video.')
    const info = await stat(path)
    if (!info.isFile()) throw new Error('That is not a file.')
    if (info.size === 0) throw new Error('That file is empty.')
    if (info.size > MAX_WALLPAPER_FILE_BYTES) throw new Error('That file is larger than 1 GB.')
    const head = Buffer.alloc(64 * 1024)
    const fh = await open(path, 'r')
    try {
      await fh.read(head, 0, head.length, 0)
    } finally {
      await fh.close()
    }
    const sniffed = sniffWallpaper(head)
    if (!sniffed || (sniffed.kind === 'video') !== isVideo) throw new Error("That file isn't a picture or video MyPet can show.")
    const sha = await sha256Of(path)
    const existing = this.repo.findBySha(sha)
    if (existing) return { profile: this.toProfile(existing), duplicate: true }
    const fileName = `${sha.slice(0, 24)}${ext === '.jpeg' ? '.jpg' : ext}`
    await copyFile(path, join(this.dir, fileName))
    const name = basename(path, extname(path)).slice(0, 60).trim() || 'My wallpaper'
    const row = this.repo.create({ name, kind: sniffed.kind, fileName, fileSha256: sha, animated: sniffed.animated })
    return { profile: this.toProfile(row), duplicate: false }
  }

  async delete(id: string): Promise<void> {
    const r = this.require(id)
    this.repo.delete(id)
    if (r.fileName && !this.repo.list().some((o) => o.fileName === r.fileName)) await rm(join(this.dir, r.fileName), { force: true })
  }

  // ---- the Windows wallpaper (before MyPet changed it) ----

  original(): SavedWindowsWallpaper | null {
    return this.state.get<SavedWindowsWallpaper>(ORIGINAL_KEY)
  }

  /** Remember the Windows wallpaper, once: later changes made by MyPet never overwrite it. */
  saveOriginal(w: Omit<SavedWindowsWallpaper, 'savedAt'>): void {
    if (!this.original()) this.state.set(ORIGINAL_KEY, { ...w, savedAt: new Date().toISOString() })
  }

  get changedWindowsWallpaper(): boolean {
    return this.state.get<boolean>(CHANGED_KEY) === true
  }

  set changedWindowsWallpaper(on: boolean) {
    if (on) this.state.set(CHANGED_KEY, true)
    else this.state.delete(CHANGED_KEY)
  }

  /** After restoring: forget the saved settings so the next change saves them afresh. */
  forgetOriginal(): void {
    this.state.delete(ORIGINAL_KEY)
    this.state.delete(CHANGED_KEY)
  }
}
