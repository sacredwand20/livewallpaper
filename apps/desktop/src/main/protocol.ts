import { protocol } from 'electron'
import { readFile, realpath, stat } from 'node:fs/promises'
import { APP_CONFIG } from '@mypet/shared-types'
import { isInside, resolveAssetUrl } from './asset-path'
import type { Logger } from './logger'

const MAX_ASSET_BYTES = 64 * 1024 * 1024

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
      if (!info.isFile() || info.size > MAX_ASSET_BYTES) return notFound()
      const body = await readFile(realFile)
      return new Response(body, {
        headers: {
          'content-type': asset.contentType,
          'access-control-allow-origin': '*',
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
        },
      })
    } catch {
      return notFound()
    }
  })
}
