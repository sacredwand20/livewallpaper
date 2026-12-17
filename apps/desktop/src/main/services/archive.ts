import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import yauzl from 'yauzl'
import yazl from 'yazl'

/**
 * ZIP archives for pet packages and backups. Writing hashes every file so it can be checked on the way
 * back in. Reading is defensive: archives may come from anywhere, so names, sizes, file types and
 * counts are checked before anything is written, and files are only ever created inside one new folder.
 */

export class ArchiveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ArchiveError'
  }
}

export interface ArchiveFile {
  /** Forward-slash path inside the archive. */
  path: string
  bytes: number
  sha256: string
}

export interface SourceFile {
  path: string
  /** File on disk. */
  abs: string
}

export interface ReadLimits {
  maxEntries: number
  maxTotalBytes: number
  /** Whether a (validated) path may appear in this kind of archive. */
  allowed: (path: string) => boolean
}

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i
const MAX_DEPTH = 8
/** Already-compressed formats are stored as they are. */
const STORED = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.mov', '.m4v', '.webm', '.mkv', '.heic', '.heif', '.mp3', '.m4a', '.ogg', '.flac', '.avif'])

/** A relative archive path made only of plain names: no drive, root, `.`/`..`, hidden files, odd characters or Windows device names. */
export function isSafeArchivePath(path: string): boolean {
  if (!path || path.length > 512) return false
  const parts = path.split('/')
  if (parts.length > MAX_DEPTH) return false
  return parts.every((p) => SEGMENT.test(p) && !p.endsWith('.') && !WINDOWS_RESERVED.test(p))
}

export async function sha256File(file: string): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk as Buffer)
    bytes += (chunk as Buffer).length
  }
  return { sha256: hash.digest('hex'), bytes }
}

/**
 * Every file under a folder, as archive paths under `prefix`. Hidden files (OS clutter such as .DS_Store)
 * and folders named in `skipDirs` at the top level are left out; any other name the archive format can't
 * carry safely stops the export rather than silently leaving a file behind.
 */
export async function listTree(dir: string, prefix: string, skipDirs: readonly string[] = []): Promise<SourceFile[]> {
  const out: SourceFile[] = []
  const walk = async (abs: string, rel: string, top: boolean): Promise<void> => {
    let entries
    try {
      entries = await readdir(abs, { withFileTypes: true })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
      throw err
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.')) continue
      if (top && e.isDirectory() && skipDirs.includes(e.name)) continue
      const path = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) await walk(join(abs, e.name), path, false)
      else if (e.isFile()) {
        if (!isSafeArchivePath(path)) throw new ArchiveError(`A file name can't be saved in the archive: ${e.name}`)
        out.push({ path, abs: join(abs, e.name) })
      }
    }
  }
  await walk(dir, prefix, true)
  return out
}

/** Hash each source file (for the manifest). */
export async function describeFiles(files: readonly SourceFile[]): Promise<ArchiveFile[]> {
  const out: ArchiveFile[] = []
  for (const f of files) out.push({ path: f.path, ...(await sha256File(f.abs)) })
  return out
}

/**
 * Write a ZIP with a JSON manifest first and then the files. Written to a temporary name next to the
 * target and renamed at the end, so a failed or cancelled export never leaves a half-written archive.
 */
export async function writeArchive(target: string, manifestName: string, manifest: unknown, files: readonly SourceFile[]): Promise<number> {
  const zip = new yazl.ZipFile()
  const part = `${target}.part`
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), manifestName)
  for (const f of files) zip.addFile(f.abs, f.path, { compress: !STORED.has(extname(f.path).toLowerCase()) })
  zip.end()
  try {
    await pipeline(zip.outputStream, createWriteStream(part, { flags: 'w' }))
    await rename(part, target)
  } catch (err) {
    await rm(part, { force: true })
    throw err
  }
  return (await stat(target)).size
}

/**
 * Remove a temporary folder. On Windows a file can stay locked for a moment after it is closed (antivirus,
 * indexing), so retry briefly, and never let a leftover temporary folder turn a finished job into an error:
 * leftovers in staging are removed at the next start.
 */
export async function removeTemp(path: string, warn?: (msg: string, err: unknown) => void): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch (err) {
    warn?.('Temporary folder not removed yet', err)
  }
}

const openZip = (file: string): Promise<yauzl.ZipFile> =>
  new Promise((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: true, decodeStrings: true, validateEntrySizes: true, strictFileNames: true }, (err, zip) =>
      err || !zip ? reject(new ArchiveError("This file isn't a MyPet archive or is damaged.")) : resolve(zip),
    ),
  )

const S_IFMT = 0o170000
const S_IFREG = 0o100000
const S_IFDIR = 0o040000

/**
 * Extract an archive into `dest`, which must not exist yet. Refused before writing anything that breaks the
 * rules: unsafe or unexpected names, duplicates, links or other special files, encryption, too many files or
 * too many bytes (sizes are also enforced while reading). Returns what was written, with hashes.
 */
export async function extractArchive(file: string, dest: string, limits: ReadLimits): Promise<Map<string, ArchiveFile>> {
  const zip = await openZip(file)
  if (zip.entryCount > limits.maxEntries) {
    zip.close()
    throw new ArchiveError('This archive has too many files.')
  }
  await mkdir(dirname(dest), { recursive: true })
  await mkdir(dest)
  const written = new Map<string, ArchiveFile>()
  let total = 0
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = (err: unknown): void => {
        zip.close()
        reject(err instanceof ArchiveError ? err : new ArchiveError("This file isn't a MyPet archive or is damaged."))
      }
      zip.on('error', fail)
      zip.on('end', () => resolve())
      zip.on('entry', (entry: yauzl.Entry) => {
        void (async () => {
          const name = entry.fileName
          const mode = (entry.externalFileAttributes >>> 16) & S_IFMT
          if (name.endsWith('/')) {
            if (mode && mode !== S_IFDIR) throw new ArchiveError('This archive contains a link or special file.')
            zip.readEntry()
            return
          }
          if (mode && mode !== S_IFREG) throw new ArchiveError('This archive contains a link or special file.')
          if (entry.isEncrypted()) throw new ArchiveError('Encrypted archives are not supported.')
          if (!isSafeArchivePath(name) || !limits.allowed(name)) throw new ArchiveError(`This archive contains an unexpected file: ${name.slice(0, 80)}`)
          if (written.has(name.toLowerCase())) throw new ArchiveError('This archive contains the same file twice.')
          total += entry.uncompressedSize
          if (total > limits.maxTotalBytes) throw new ArchiveError('This archive is too large.')
          const target = join(dest, ...name.split('/'))
          await mkdir(dirname(target), { recursive: true })
          const hash = createHash('sha256')
          let bytes = 0
          const counter = new Transform({
            transform(chunk: Buffer, _enc, cb) {
              bytes += chunk.length
              if (bytes > entry.uncompressedSize) return cb(new ArchiveError('This archive is damaged.'))
              hash.update(chunk)
              cb(null, chunk)
            },
          })
          const stream = await new Promise<NodeJS.ReadableStream>((res, rej) => zip.openReadStream(entry, (err, s) => (err || !s ? rej(err) : res(s))))
          await pipeline(stream, counter, createWriteStream(target, { flags: 'wx' }))
          written.set(name.toLowerCase(), { path: name, bytes, sha256: hash.digest('hex') })
          zip.readEntry()
        })().catch(fail)
      })
      zip.readEntry()
    })
  } catch (err) {
    await removeTemp(dest)
    throw err
  }
  return new Map([...written.values()].map((f) => [f.path, f]))
}

/** Check extracted files against the manifest's list: every file present with the same size and SHA-256, nothing extra. */
export function verifyAgainstManifest(written: ReadonlyMap<string, ArchiveFile>, listed: readonly ArchiveFile[], manifestName: string): void {
  const expected = new Map(listed.map((f) => [f.path, f]))
  if (expected.size !== listed.length) throw new ArchiveError('This archive lists a file twice.')
  for (const [path, f] of written) {
    if (path === manifestName) continue
    const e = expected.get(path)
    if (!e) throw new ArchiveError(`This archive contains a file it doesn't list: ${path.slice(0, 80)}`)
    if (e.bytes !== f.bytes || e.sha256 !== f.sha256) throw new ArchiveError(`A file in this archive is damaged: ${path.slice(0, 80)}`)
  }
  for (const path of expected.keys()) if (!written.has(path)) throw new ArchiveError(`A file is missing from this archive: ${path.slice(0, 80)}`)
}
