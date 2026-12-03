import { extname, isAbsolute, join, relative, sep } from 'node:path'

/** File types the asset protocol will serve. */
export const ASSET_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
})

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
