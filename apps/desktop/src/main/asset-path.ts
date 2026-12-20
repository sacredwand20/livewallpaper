import { extname, isAbsolute, join, relative, sep } from 'node:path'

/** File types the asset protocol will serve. */
export const ASSET_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  // Animated pictures chosen as live wallpapers.
  '.gif': 'image/gif',
  // Videos, for previews while trimming (served from the pets folder only, with Range support).
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  // The user's own sounds for their pets.
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
})

export const isVideoType = (contentType: string): boolean => contentType.startsWith('video/')

/** Parse a single "bytes=a-b" range. Returns null for no/invalid range (serve the whole file). */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return null
  let start: number
  let end: number
  if (m[1] === '') {
    const suffix = Number(m[2])
    if (suffix === 0) return 'unsatisfiable'
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return 'unsatisfiable'
  return { start, end }
}

export interface ResolvedAsset {
  file: string
  root: string
  contentType: string
}

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** True if `child` is `root` itself or inside it (lexically). */
export function isInside(root: string, child: string): boolean {
  const rel = relative(root, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && rel.split(sep)[0] !== '..')
}

/**
 * Map an asset URL such as `mypet-asset://builtin/sample-chelsea/cutout.png` to a file inside one
 * of the allowed roots. Anything unusual (unknown host, traversal, encoded separators, hidden
 * files, other file types) is rejected with null.
 */
export function resolveAssetUrl(
  rawUrl: string,
  protocol: string,
  roots: Readonly<Record<string, string>>,
): ResolvedAsset | null {
  // The URL parser silently collapses dot segments; refuse them up front instead.
  if (/%2e|\/\.\.?(?:[/?#]|$)/i.test(rawUrl)) return null
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== `${protocol}:` || url.username || url.password || url.port) return null
  const root = Object.hasOwn(roots, url.hostname) ? roots[url.hostname] : undefined
  if (!root) return null

  const encoded = url.pathname.split('/').slice(1)
  if (encoded.length === 0 || encoded.length > 6) return null
  const segments: string[] = []
  for (const part of encoded) {
    let s: string
    try {
      s = decodeURIComponent(part)
    } catch {
      return null
    }
    if (!SEGMENT.test(s) || s.includes('..')) return null
    segments.push(s)
  }
  const contentType = ASSET_TYPES[extname(segments[segments.length - 1] ?? '').toLowerCase()]
  if (!contentType) return null
  const file = join(root, ...segments)
  if (!isInside(root, file)) return null
  return { file, root, contentType }
}
