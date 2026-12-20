import { assetRect, createAlphaMask, pickEvictions, resolveBehaviorAsset, type AlphaMask } from '@mypet/desktop-overlay'
import type { Behavior, PhotoMotion, Rect, VisualAsset, VisualModel } from '@mypet/shared-types'
import type { PetRenderer } from './renderers'

const MARGIN = 12
const masks = new WeakMap<ImageBitmap, AlphaMask>()

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not load pet image (${res.status})`)
  return createImageBitmap(await res.blob())
}

export function maskOf(bmp: ImageBitmap): AlphaMask {
  let m = masks.get(bmp)
  if (!m) {
    const canvas = new OffscreenCanvas(bmp.width, bmp.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('2D canvas unavailable')
    ctx.drawImage(bmp, 0, 0)
    m = createAlphaMask(ctx.getImageData(0, 0, bmp.width, bmp.height).data, bmp.width, bmp.height)
    masks.set(bmp, m)
  }
  return m
}

/**
 * Decoded frames kept per pet window. Long animations from videos can be large (240 frames of
 * 512 px is about 250 MB decoded), so assets not on screen are released, least recently used
 * first, once this is exceeded. They are loaded again when needed.
 */
export const FRAME_CACHE_BYTES = 192 * 1024 * 1024

/** Frames of one asset, loaded on first use and released when the pet's artwork changes. */
class AssetFrames {
  frames: (ImageBitmap | null)[]
  lastUsed = 0
  private loading: Promise<void> | null = null
  constructor(readonly asset: VisualAsset) {
    this.frames = asset.urls.map(() => null)
  }
  get bytes(): number {
    let n = 0
    for (const f of this.frames) if (f) n += f.width * f.height * 4
    return n
  }
  load(): Promise<void> {
    this.loading ??= (async () => {
      // A few at a time so a long animation doesn't stall the window.
      const queue = this.asset.urls.map((u, i) => [u, i] as const)
      const worker = async (): Promise<void> => {
        for (let next = queue.shift(); next && !this.closed; next = queue.shift()) {
          const bmp = await loadBitmap(next[0])
          if (this.closed) bmp.close()
          else this.frames[next[1]] = bmp
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()])
    })()
    return this.loading
  }
  get ready(): boolean {
    return this.frames.every((f) => f !== null)
  }
  private closed = false
  close(): void {
    this.closed = true
    for (const f of this.frames) f?.close()
  }
}



export interface PlayerState {
  model: VisualModel
  scale: number
  opacity: number
}

/**
 * Plays a pet's own poses and animations. Still photos get optional simulated motion (breathing
 * and a slight sway), which is labelled as simulated in the app: it is not real movement.
 */
export class PetPlayer {
  private cache = new Map<string, AssetFrames>()
  private current: AssetFrames | null = null
  private frameIndex = 0
  private elapsed = 0
  private motionClock = Math.random() * 10_000
  private flip = false
  private once = false
  private onceDone: (() => void) | null = null
  private drawnRect: Rect = { x: 0, y: 0, width: 0, height: 0 }
  private drawnFrame: ImageBitmap | null = null
  private wantKey = ''
  private fpsCap = 30
  private cacheBytes = FRAME_CACHE_BYTES

  constructor(
    private readonly renderer: PetRenderer,
    private state: PlayerState,
  ) {
    renderer.onTick((dt) => this.tick(dt))
  }

  /** The performance preset: the highest frame rate to draw at and how much decoded artwork to keep. */
  setPerformance(p: { petFps: number; cacheMB: number }): void {
    this.fpsCap = Math.min(60, Math.max(1, p.petFps))
    this.cacheBytes = Math.max(16, p.cacheMB) * 1024 * 1024
    this.renderer.setMaxFps(this.maxFps())
    this.trimCache()
  }

  /** Frame rate the window draws at now (for tests and diagnostics). */
  get drawFps(): number {
    return this.maxFps()
  }

  get rect(): Rect {
    return this.drawnRect
  }

  get frame(): ImageBitmap | null {
    return this.drawnFrame
  }

  get currentKey(): string {
    return this.current?.asset.key ?? ''
  }

  async setModel(model: VisualModel): Promise<void> {
    this.state = { ...this.state, model }
    const keys = new Set(model.assets.map((a) => a.key))
    for (const [k, v] of this.cache) {
      const same = model.assets.find((a) => a.key === k)
      if (!keys.has(k) || JSON.stringify(same?.urls) !== JSON.stringify(v.asset.urls)) {
        if (this.current === v) this.current = null
        this.drop(k, v)
      }
    }
    await this.showKey(this.wantKey && keys.has(this.wantKey) ? this.wantKey : model.defaultAsset)
  }

  setScale(scale: number): void {
    this.state = { ...this.state, scale }
    this.redraw()
  }

  setOpacity(opacity: number): void {
    this.state = { ...this.state, opacity }
    this.redraw()
  }

  /** Switch to the artwork for a behaviour (falling back to related artwork of the same pet). */
  async play(behavior: Behavior, facing?: 'left' | 'right', once = false): Promise<void> {
    const { key } = resolveBehaviorAsset(this.state.model, behavior)
    if (facing) this.setFacing(facing)
    await new Promise<void>((resolve) => {
      this.once = once
      this.onceDone = once ? resolve : null
      void this.showKey(key).then(() => {
        if (!once) resolve()
      })
    })
  }

  setFacing(facing: 'left' | 'right'): void {
    const a = this.current?.asset
    this.flip = !!a && this.state.model.allowMirror && a.facing !== 'front' && a.facing !== facing
    this.redraw()
  }

  private async showKey(key: string): Promise<void> {
    this.wantKey = key
    const asset = this.state.model.assets.find((a) => a.key === key) ?? this.state.model.assets[0]
    if (!asset) return
    let entry = this.cache.get(asset.key)
    if (!entry) {
      entry = new AssetFrames(asset)
      this.cache.set(asset.key, entry)
    }
    await entry.load()
    if (this.wantKey !== key || this.cache.get(asset.key) !== entry) return
    entry.lastUsed = performance.now()
    this.current = entry
    this.trimCache()
    this.frameIndex = 0
    this.elapsed = 0
    this.renderer.setMaxFps(this.maxFps())
    this.redraw()
  }

  private maxFps(): number {
    const a = this.current?.asset
    if (!a) return 4
    if (a.kind === 'animation' && a.urls.length > 1) return Math.min(this.fpsCap, Math.max(8, Math.ceil(a.fps * a.speed)))
    return this.state.model.photoMotion === 'static' ? 2 : Math.min(this.fpsCap, 24)
  }

  private tick(dt: number): void {
    const entry = this.current
    if (!entry) return
    const a = entry.asset
    this.motionClock += dt
    if (a.kind === 'animation' && a.urls.length > 1) {
      this.elapsed += dt * a.speed
      const n = a.urls.length
      const raw = Math.floor((this.elapsed / 1000) * a.fps)
      let idx: number
      if (a.loopMode === 'pingpong' && n > 1) {
        const period = 2 * n - 2
        const p = raw % period
        idx = p < n ? p : period - p
      } else if (a.loopMode === 'once' || this.once) {
        idx = Math.min(raw, n - 1)
        if (raw >= n && this.onceDone) {
          const done = this.onceDone
          this.onceDone = null
          done()
        }
      } else {
        idx = raw % n
      }
      if (idx !== this.frameIndex) {
        this.frameIndex = idx
        this.redraw()
      }
    } else if (this.state.model.photoMotion !== 'static') {
      this.redraw()
      if (this.once && this.onceDone && this.motionClock > 1500) {
        const done = this.onceDone
        this.onceDone = null
        done()
      }
    }
  }

  private motion(photoMotion: PhotoMotion, isPose: boolean): { breathe: number; tilt: number } {
    if (!isPose || photoMotion === 'static') return { breathe: 1, tilt: 0 }
    const t = this.motionClock / 1000
    const breathe = 1 + (photoMotion === 'lively' ? 0.016 : 0.011) * Math.sin((2 * Math.PI * t) / 3.4)
    const tilt = photoMotion === 'lively' ? 0.012 * Math.sin((2 * Math.PI * t) / 7.3) : 0
    return { breathe, tilt }
  }

  redraw(): void {
    const entry = this.current
    if (!entry) return
    const frame = entry.frames[this.frameIndex] ?? entry.frames[0]
    if (!frame) return
    const a = entry.asset
    // Mirror the geometry too, so the feet stay on the same spot when the pet turns around.
    const geom = this.flip ? { ...a, anchorX: a.width - a.anchorX } : a
    const rect = assetRect(geom, this.state.model.box, this.state.scale, { x: MARGIN, y: MARGIN })
    const { breathe, tilt } = this.motion(this.state.model.photoMotion, a.kind === 'pose')
    this.renderer.draw(frame, a.urls[this.frameIndex] ?? a.urls[0] ?? '', { rect, flip: this.flip, breathe, tilt, opacity: this.state.opacity })
    this.drawnRect = rect
    this.drawnFrame = frame
  }

  /** True if a window point is over a visible pixel of the current frame. */
  hits(p: { x: number; y: number }, maskHit: (m: AlphaMask, u: number, v: number) => boolean): boolean {
    const f = this.drawnFrame
    const r = this.drawnRect
    if (!f || r.width <= 0 || r.height <= 0) return false
    let u = (p.x - r.x) / r.width
    const v = (p.y - r.y) / r.height
    if (u < 0 || u > 1 || v < 0 || v > 1) return false
    if (this.flip) u = 1 - u
    return maskHit(maskOf(f), u, v)
  }

  private drop(key: string, entry: AssetFrames): void {
    this.renderer.release(entry.frames.filter((f): f is ImageBitmap => f !== null))
    entry.close()
    this.cache.delete(key)
  }

  /** Release assets that aren't on screen once decoded frames pass the budget. */
  private trimCache(): void {
    const keep = new Set([this.current?.asset.key ?? '', this.wantKey])
    const entries = [...this.cache.entries()].map(([key, e]) => ({ key, bytes: e.bytes, lastUsed: e.lastUsed }))
    for (const key of pickEvictions(entries, keep, this.cacheBytes)) {
      const e = this.cache.get(key)
      if (e) this.drop(key, e)
    }
  }

  /** Decoded bytes held now (for diagnostics and tests). */
  get cachedBytes(): number {
    let n = 0
    for (const e of this.cache.values()) n += e.bytes
    return n
  }

  dispose(): void {
    for (const v of this.cache.values()) v.close()
    this.cache.clear()
  }
}
