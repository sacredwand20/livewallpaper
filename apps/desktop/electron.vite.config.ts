import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import appConfig from '../../packages/shared-types/src/app-config.json'

const root = process.cwd()
const asset = `${appConfig.assetProtocol}:`

/** The commit this build was made from (shown in Help and in diagnostic reports). */
function buildCommit(): string {
  const fromCi = process.env.GITHUB_SHA?.trim()
  if (fromCi && /^[0-9a-f]{7,40}$/.test(fromCi)) return fromCi.slice(0, 12)
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}
const commit = JSON.stringify(buildCommit())

/**
 * Content Security Policy injected into every renderer page.
 * Production is strict (no inline or eval scripts). The dev server needs inline scripts and a
 * websocket for hot reload, so the dev policy is relaxed — it is never shipped.
 */
function contentSecurityPolicy(): Plugin {
  let isDev = false
  return {
    name: 'mypet-csp',
    configResolved(config) {
      isDev = config.command === 'serve'
    },
    transformIndexHtml() {
      const policy = [
        "default-src 'none'",
        isDev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        `img-src 'self' data: blob: ${asset}`,
        `connect-src 'self' ${asset}${isDev ? ' ws://localhost:* http://localhost:*' : ''}`,
        "font-src 'self' data:",
        "worker-src 'self' blob:",
        "media-src 'self' blob: " + asset,
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-src 'none'",
      ].join('; ')
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }]
    },
  }
}

export default defineConfig({
  main: {
    define: { __MYPET_COMMIT__: commit },
    build: {
      externalizeDeps: true,
      rolldownOptions: {
        input: { index: resolve(root, 'src/main/index.ts') },
      },
    },
  },
  preload: {
    build: {
      // Sandboxed preloads cannot require node_modules: bundle everything into each entry.
      externalizeDeps: false,
      isolatedEntries: true,
      rolldownOptions: {
        input: {
          app: resolve(root, 'src/preload/app.ts'),
          pet: resolve(root, 'src/preload/pet.ts'),
          wallpaper: resolve(root, 'src/preload/wallpaper.ts'),
          bubble: resolve(root, 'src/preload/bubble.ts'),
        },
      },
    },
  },
  renderer: {
    root: resolve(root, 'src/renderer'),
    plugins: [react(), tailwindcss(), contentSecurityPolicy()],
    build: {
      rolldownOptions: {
        input: {
          app: resolve(root, 'src/renderer/app/index.html'),
          pet: resolve(root, 'src/renderer/pet/index.html'),
          wallpaper: resolve(root, 'src/renderer/wallpaper/index.html'),
          bubble: resolve(root, 'src/renderer/bubble/index.html'),
          toy: resolve(root, 'src/renderer/toy/index.html'),
        },
      },
    },
  },
})
