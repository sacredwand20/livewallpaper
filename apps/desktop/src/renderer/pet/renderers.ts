// Registers PixiJS shader code paths that work without 'unsafe-eval', so the strict CSP holds.
import 'pixi.js/unsafe-eval'
import { Application, Sprite, Texture } from 'pixi.js'
import type { Rect } from '@mypet/shared-types'

/** Where and how to draw the current frame. */
export interface FrameDraw {
  /** Rect of the frame (unflipped, unanimated), in window CSS pixels. */
  rect: Rect
  /** Mirror horizontally around the feet. */
  flip: boolean
  /** Simulated motion for still photos: vertical stretch and tilt around the feet. */
  breathe: number
  tilt: number
  opacity: number
}

/** Draws the pet. PixiJS (WebGL) normally; plain <img> elements if WebGL is unavailable. */
export interface PetRenderer {
  readonly kind: 'pixi' | 'dom'
  draw(frame: ImageBitmap, url: string, d: FrameDraw): void
  /** Called every animation frame while something moves; returns a stop function. */
  onTick(fn: (deltaMs: number) => void): () => void
  setMaxFps(fps: number): void
  setPaused(paused: boolean): void
  /** Free anything kept for these frames (they are about to be closed). */
  release(frames: ImageBitmap[]): void
  destroy(): void
}

export async function createPixiRenderer(stage: HTMLElement): Promise<PetRenderer> {
  const app = new Application()
  await app.init({
    backgroundAlpha: 0,
    antialias: true,
    autoDensity: true,
    resolution: window.devicePixelRatio || 1,
    resizeTo: window,
    preference: 'webgl',
  })
  stage.appendChild(app.canvas)
  const sprite = new Sprite()
  app.stage.addChild(sprite)
  const textures = new Map<ImageBitmap, Texture>()
  const texture = (bmp: ImageBitmap): Texture => {
    let t = textures.get(bmp)
    if (!t) {
      t = Texture.from(bmp)
      textures.set(bmp, t)
      if (textures.size > 400) {
        const [oldBmp, oldTex] = textures.entries().next().value as [ImageBitmap, Texture]
        textures.delete(oldBmp)
        if (oldTex !== sprite.texture) oldTex.destroy(true)
      }
    }
    return t
  }
  return {
    kind: 'pixi',
    draw(frame, _url, d) {
      sprite.texture = texture(frame)
      // Pivot at the feet (bottom centre) so breathing, tilting and mirroring stay grounded.
      sprite.anchor.set(0.5, 1)
      sprite.position.set(d.rect.x + d.rect.width / 2, d.rect.y + d.rect.height)
      const sx = d.rect.width / frame.width
      const sy = d.rect.height / frame.height
      sprite.scale.set((d.flip ? -1 : 1) * sx * (1 - (d.breathe - 1) * 0.35), sy * d.breathe)
      sprite.rotation = d.tilt
      sprite.alpha = d.opacity
    },
    onTick(fn) {
      const cb = (t: { deltaMS: number }): void => fn(t.deltaMS)
      app.ticker.add(cb)
      return () => app.ticker.remove(cb)
    },
    setMaxFps(fps) {
      app.ticker.maxFPS = fps
    },
    setPaused(paused) {
      if (paused) app.ticker.stop()
      else app.ticker.start()
    },
    release(frames) {
      for (const f of frames) {
        const t = textures.get(f)
        if (!t) continue
        textures.delete(f)
        if (t !== sprite.texture) t.destroy(true)
      }
    },
    destroy() {
      app.destroy(true, { children: true, texture: true })
    },
  }
}

export function createDomRenderer(stage: HTMLElement): PetRenderer {
  const img = document.createElement('img')
  img.className = 'fallback-img'
  img.alt = ''
  stage.appendChild(img)
  const ticks = new Set<(d: number) => void>()
  let maxFps = 30
  let paused = false
  let last = performance.now()
  let raf = 0
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop)
    if (paused || now - last < 1000 / maxFps - 1) return
    const delta = now - last
    last = now
    for (const fn of ticks) fn(delta)
  }
  raf = requestAnimationFrame(loop)
  return {
    kind: 'dom',
    draw(_frame, url, d) {
      if (img.getAttribute('src') !== url) img.src = url
      Object.assign(img.style, {
        left: `${d.rect.x}px`,
        top: `${d.rect.y}px`,
        width: `${d.rect.width}px`,
        height: `${d.rect.height}px`,
        opacity: String(d.opacity),
        transformOrigin: '50% 100%',
        transform: `scaleX(${d.flip ? -1 : 1}) rotate(${d.tilt}rad) scale(${1 - (d.breathe - 1) * 0.35}, ${d.breathe})`,
      })
    },
    onTick(fn) {
      ticks.add(fn)
      return () => ticks.delete(fn)
    },
    setMaxFps(fps) {
      maxFps = fps
    },
    setPaused(p) {
      paused = p
    },
    release() {},
    destroy() {
      cancelAnimationFrame(raf)
      img.remove()
    },
  }
}
