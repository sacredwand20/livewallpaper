import { app, shell, type Session } from 'electron'
import { isAnyPageUrl, isPageUrl } from './pages'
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

/**
 * The only exception to "no microphone": optional voice input. The main app page may open the
 * microphone (audio only, never the camera) during the few seconds after the user pressed its
 * microphone button, and only while voice input is turned on and its model is installed.
 */
export class MicrophoneGate {
  private until = 0
  constructor(private readonly now: () => number = Date.now) {}
  arm(ms = 5000): void {
    this.until = this.now() + ms
  }
  disarm(): void {
    this.until = 0
  }
  get armed(): boolean {
    return this.now() < this.until
  }
}

export const microphoneGate = new MicrophoneGate()

/** Whether a media permission is the push-to-talk microphone request we allow. */
export function allowsMicrophone(
  permission: string,
  mediaTypes: readonly string[] | undefined,
  pageUrl: string,
  isAppPage: (url: string) => boolean,
  gate: { armed: boolean },
  voiceReady: () => boolean,
): boolean {
  if (permission !== 'media') return false
  if (!mediaTypes || mediaTypes.length === 0 || mediaTypes.some((t) => t !== 'audio')) return false
  return gate.armed && isAppPage(pageUrl) && voiceReady()
}

let voiceReady: () => boolean = () => false
/** Set once the speech service exists. */
export function setVoiceReady(fn: () => boolean): void {
  voiceReady = fn
}

/** No camera, notifications-from-pages, downloads or other browser permissions; see MicrophoneGate. */
export function hardenSession(ses: Session): void {
  // Chromium otherwise downloads spell-check dictionaries from Google's CDN at startup.
  // The app makes no network requests of its own, so switch that off.
  ses.setSpellCheckerEnabled(false)
  ses.setSpellCheckerLanguages([])
  const isApp = (url: string): boolean => isPageUrl(url, 'app')
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    let ok = false
    try {
      const types = (details as { mediaTypes?: string[] }).mediaTypes
      ok = allowsMicrophone(permission, types, wc.getURL(), isApp, microphoneGate, voiceReady)
    } catch {
      ok = false
    }
    // One request per press of the button.
    if (ok) microphoneGate.disarm()
    callback(ok)
  })
  ses.setPermissionCheckHandler((wc, permission, _origin, details) => {
    try {
      const type = (details as { mediaType?: string }).mediaType
      return !!wc && allowsMicrophone(permission, type ? [type] : undefined, wc.getURL(), isApp, microphoneGate, voiceReady)
    } catch {
      return false
    }
  })
  ses.setDevicePermissionHandler(() => false)
  ses.on('will-download', (event) => event.preventDefault())
}
