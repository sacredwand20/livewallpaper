import { app, BrowserWindow, screen, type Rectangle, type WebContents } from 'electron'
import { IPC_ACTIVITIES as A, type Bubble } from '@mypet/shared-types'
import { loadPage } from '../pages'
import type { Logger } from '../logger'

const WIDTH = 300
const MIN_HEIGHT = 90
const MAX_HEIGHT = 320
/** How far the bubble's tail overlaps the top of the pet window (the window has a transparent margin). */
const OVERLAP = 18

export interface BubbleDeps {
  preload: string
  log: Logger
  /** The window of the pet that speaks, if it is on screen. */
  petWindow: (petId: string) => BrowserWindow | null
  onTop: () => boolean
}

/**
 * One small transparent window that shows the current speech bubble above the pet that says it.
 * It never takes focus when it appears (it's shown inactive), follows the pet when it moves, and
 * is hidden when there's nothing to say.
 */
export class BubbleWindow {
  private win: BrowserWindow | null = null
  private ready = false
  private bubble: Bubble | null = null
  private height = 120
  private anchor: BrowserWindow | null = null
  private readonly follow = (): void => this.place()

  constructor(private readonly deps: BubbleDeps) {}

  isBubbleWindow(wc: WebContents): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.webContents === wc
  }

  get showing(): Bubble | null {
    return this.win && this.win.isVisible() ? this.bubble : null
  }

  /** Show this bubble above its pet's window, or hide the bubble (null). False if the pet isn't on screen. */
  show(bubble: Bubble | null): boolean {
    const anchor = bubble?.petId ? this.deps.petWindow(bubble.petId) : null
    if (!bubble || !anchor || anchor.isDestroyed() || !anchor.isVisible()) {
      this.bubble = null
      this.setAnchor(null)
      if (this.win && !this.win.isDestroyed()) {
        this.win.hide()
        if (this.ready) this.win.webContents.send(A.pageShow, null)
      }
      return !bubble
    }
    const changed = this.bubble?.id !== bubble.id
    this.bubble = bubble
    this.setAnchor(anchor)
    const win = this.ensure()
    if (this.ready && changed) win.webContents.send(A.pageShow, bubble)
    if (this.ready) {
      this.place()
      if (!win.isVisible()) win.showInactive()
    }
    return true
  }

  private setAnchor(anchor: BrowserWindow | null): void {
    if (this.anchor === anchor) return
    if (this.anchor && !this.anchor.isDestroyed()) {
      this.anchor.off('move', this.follow)
      this.anchor.off('resize', this.follow)
    }
    this.anchor = anchor
    if (anchor) {
      anchor.on('move', this.follow)
      anchor.on('resize', this.follow)
      anchor.once('closed', () => {
        if (this.anchor === anchor) {
          this.anchor = null
          this.win?.hide()
        }
      })
    }
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    this.ready = false
    const win = new BrowserWindow({
      width: WIDTH,
      height: this.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: this.deps.onTop(),
      title: 'MyPet message',
      ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
      webPreferences: {
        preload: this.deps.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        autoplayPolicy: 'no-user-gesture-required',
        devTools: !app.isPackaged,
      },
    })
    this.win = win
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
        this.ready = false
      }
    })
    win.webContents.on('render-process-gone', (_e, details) => {
      this.deps.log.warn('Speech bubble stopped; it will be recreated', { reason: details.reason })
      if (!win.isDestroyed()) win.destroy()
    })
    void loadPage(win, 'bubble').catch((err) => this.deps.log.warn('Speech bubble failed to load', err))
    return win
  }

  /** The bubble page is ready: show what's waiting. */
  handleReady(): void {
    this.ready = true
    const b = this.bubble
    this.bubble = null
    if (b) this.show(b)
  }

  handleResize(height: number): void {
    this.height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)))
    this.place()
  }

  settingsChanged(): void {
    if (this.win && !this.win.isDestroyed()) this.win.setAlwaysOnTop(this.deps.onTop())
  }

  /** Above the pet, centred, kept inside the pet's display; below it if there's no room above. */
  private place(): void {
    const win = this.win
    const anchor = this.anchor
    if (!win || win.isDestroyed() || !anchor || anchor.isDestroyed()) return
    const a = anchor.getBounds()
    const area = screen.getDisplayMatching(a).workArea
    const clampX = (x: number): number => Math.min(Math.max(x, area.x), area.x + area.width - WIDTH)
    let y = a.y - this.height + OVERLAP
    if (y < area.y) y = Math.min(a.y + a.height - OVERLAP, area.y + area.height - this.height)
    const bounds: Rectangle = { x: Math.round(clampX(a.x + a.width / 2 - WIDTH / 2)), y: Math.round(y), width: WIDTH, height: this.height }
    win.setBounds(bounds)
  }

  dispose(): void {
    this.setAnchor(null)
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}
