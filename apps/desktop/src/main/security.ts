import { app, shell, type Session } from 'electron'
import { isAnyPageUrl } from './pages'
import type { Logger } from './logger'

/** Links from our pages may open in the user's browser, but only plain https URLs. */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password
  } catch {
    return false
  }
}

/** App-wide rules for every web page the app creates. */
export function hardenWebContents(log: Logger): void {
  app.on('web-contents-created', (_event, contents) => {
    // Fails closed: if the check itself throws, the navigation is blocked.
    const block = (event: { preventDefault(): void }, url: string): void => {
      let allowed = false
      try {
        allowed = isAnyPageUrl(url)
      } catch {
        allowed = false
      }
      if (allowed) return
      event.preventDefault()
      log.warn('Blocked navigation', { url })
    }
    contents.on('will-navigate', block)
    contents.on('will-redirect', block)
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) void shell.openExternal(url)
      else log.warn('Blocked window.open', { url })
      return { action: 'deny' }
    })
  })
}

/** No camera, microphone, notifications-from-pages, downloads or other browser permissions. */
export function hardenSession(ses: Session): void {
  // Chromium otherwise downloads spell-check dictionaries from Google's CDN at startup.
  // The app makes no network requests of its own, so switch that off.
  ses.setSpellCheckerEnabled(false)
  ses.setSpellCheckerLanguages([])
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.setDevicePermissionHandler(() => false)
  ses.on('will-download', (event) => event.preventDefault())
}
