import { app, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export type PageName = 'app' | 'pet' | 'wallpaper' | 'bubble' | 'toy'

/** Vite dev server URL: only in development builds, and only a local http address. */
function devServerUrl(): string | undefined {
  if (app.isPackaged) return undefined
  const raw = process.env.ELECTRON_RENDERER_URL?.trim()
  if (!raw) return undefined
  try {
    const u = new URL(raw)
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]'
    return u.protocol === 'http:' && local ? u.origin : undefined
  } catch {
    return undefined
  }
}

function pageFile(page: PageName): string {
  return join(__dirname, '..', 'renderer', page, 'index.html')
}

export function loadPage(win: BrowserWindow, page: PageName, hash?: string): Promise<void> {
  const dev = devServerUrl()
  if (dev) return win.loadURL(`${dev}/${page}/index.html${hash ? `#${hash}` : ''}`)
  return win.loadFile(pageFile(page), hash ? { hash } : undefined)
}

/** True if `url` is exactly one of our own renderer pages (ignoring query and hash). */
export function isPageUrl(url: string, page: PageName): boolean {
  const clean = url.split('#')[0]?.split('?')[0] ?? ''
  if (clean === pathToFileURL(pageFile(page)).href) return true
  const dev = devServerUrl()
  return dev !== undefined && clean === new URL(`/${page}/index.html`, dev).href
}

export function isAnyPageUrl(url: string): boolean {
  return isPageUrl(url, 'app') || isPageUrl(url, 'pet') || isPageUrl(url, 'wallpaper') || isPageUrl(url, 'bubble') || isPageUrl(url, 'toy')
}
