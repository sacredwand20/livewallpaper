import { protocol } from 'electron'
import { createReadStream } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { APP_CONFIG } from '@mypet/shared-types'
import { isInside, isVideoType, parseRange, resolveAssetUrl } from './asset-path'
import type { Logger } from './logger'

const MAX_ASSET_BYTES = 64 * 1024 * 1024
const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024

/** Must run before the app is ready. */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_CONFIG.assetProtocol,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ])
}

/**
 * Serve pet artwork to our own pages. Only image files inside the given roots are served, after
 * resolving symlinks, so a page can never read arbitrary files from disk.
 */
export function handleAssetProtocol(roots: Record<string, string>, log: Logger): void {
  const notFound = (): Response => new Response(null, { status: 404 })
  protocol.handle(APP_CONFIG.assetProtocol, async (request) => {
    if (request.method !== 'GET') return new Response(null, { status: 405 })
    const asset = resolveAssetUrl(request.url, APP_CONFIG.assetProtocol, roots)
    if (!asset) {
      log.warn('Rejected asset request', { url: request.url })
      return notFound()
    }
    try {
      const [realFile, realRoot] = await Promise.all([realpath(asset.file), realpath(asset.root)])
      if (!isInside(realRoot, realFile)) return notFound()
      const info = await stat(realFile)
      const video = isVideoType(asset.contentType)
      if (!info.isFile() || info.size > (video ? MAX_VIDEO_BYTES : MAX_ASSET_BYTES)) return notFound()
      const headers: Record<string, string> = {
        'content-type': asset.contentType,
        'access-control-allow-origin': '*',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      }
      if (!video) return new Response(await readFile(realFile), { headers })
      // Videos are streamed, with byte ranges so the player can seek.
      headers['accept-ranges'] = 'bytes'
      const range = parseRange(request.headers.get('range'), info.size)
      if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${info.size}` } })
      const { start, end } = range ?? { start: 0, end: info.size - 1 }
      const stream = Readable.toWeb(createReadStream(realFile, { start, end })) as ReadableStream<Uint8Array>
      headers['content-length'] = String(end - start + 1)
      if (range) headers['content-range'] = `bytes ${start}-${end}/${info.size}`
      return new Response(stream, { status: range ? 206 : 200, headers })
    } catch {
      return notFound()
    }
  })
}
