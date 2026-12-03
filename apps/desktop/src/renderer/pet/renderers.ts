// Registers PixiJS shader code paths that work without 'unsafe-eval', so the strict CSP holds.
import 'pixi.js/unsafe-eval'
import { Application, Sprite, Texture } from 'pixi.js'
import type { Rect } from '@mypet/shared-types'

/** Draws the pet's image. PixiJS (WebGL) normally; a plain <img> if WebGL is unavailable. */
export interface PetRenderer {
  readonly kind: 'pixi' | 'dom'
  layout(rect: Rect): void
  setOpacity(opacity: number): void
}

export async function createPixiRenderer(stage: HTMLElement, bitmap: ImageBitmap): Promise<PetRenderer> {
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
  const sprite = new Sprite(Texture.from(bitmap))
  app.stage.addChild(sprite)
  return {
    kind: 'pixi',
    layout(rect) {
      sprite.position.set(rect.x, rect.y)
      sprite.width = rect.width
      sprite.height = rect.height
    },
    setOpacity(opacity) {
      sprite.alpha = opacity
    },
  }
}

export function createDomRenderer(stage: HTMLElement, url: string): PetRenderer {
  const img = document.createElement('img')
  img.className = 'fallback-img'
  img.alt = ''
  img.src = url
  stage.appendChild(img)
  return {
    kind: 'dom',
    layout(rect) {
      Object.assign(img.style, {
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      })
    },
    setOpacity(opacity) {
      img.style.opacity = String(opacity)
    },
  }
}
