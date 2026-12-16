import { app, BrowserWindow, nativeTheme, type WebContents } from 'electron'
import { APP_CONFIG, IPC, type AppPage, type NavTarget } from '@mypet/shared-types'
import { loadPage } from '../pages'
import type { Logger } from '../logger'

export interface MainWindowDeps {
  preload: string
  icon: string
  log: Logger
  /** Called when the user closes the window while the app keeps running in the tray. */
  onClosedToTray: () => void
  isQuitting: () => boolean
}

/** The main app window. Closing it leaves the app (and the pet) running in the tray. */
export class MainWindowController {
  private win: BrowserWindow | null = null

  constructor(private readonly deps: MainWindowDeps) {}

  isWebContents(wc: WebContents): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.webContents === wc
  }

  get window(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null
  }

  show(to?: AppPage | NavTarget): void {
    const target: NavTarget | undefined = typeof to === 'string' ? { page: to } : to
    const existing = this.window
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      if (target) existing.webContents.send(IPC.appNavigate, target)
      return
    }
    this.create(target)
  }

  send(channel: string, payload?: unknown): void {
    const w = this.window
    if (w && !w.webContents.isLoading()) w.webContents.send(channel, payload)
  }

  private create(target?: NavTarget): void {
    const dark = nativeTheme.shouldUseDarkColors
    const win = new BrowserWindow({
      width: 1120,
      height: 760,
      minWidth: 900,
      minHeight: 620,
      show: false,
      title: APP_CONFIG.appName,
      icon: this.deps.icon,
      backgroundColor: dark ? '#1E1915' : '#FBF6EF',
      autoHideMenuBar: true,
      webPreferences: {
        preload: this.deps.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    })
    this.win = win
    win.once('ready-to-show', () => win.show())
    win.on('close', () => {
      if (!this.deps.isQuitting()) this.deps.onClosedToTray()
    })
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    win.webContents.on('render-process-gone', (_e, details) => this.deps.log.error('Main window renderer gone', details))
    loadPage(win, 'app', target ? (target.petId ? `${target.page}/${target.petId}` : target.page) : undefined).catch((err) => this.deps.log.error('Failed to load main window', err))
  }
}
