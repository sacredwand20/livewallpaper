import type { EnvironmentId } from '@mypet/shared-types'

/**
 * The built-in wallpaper scenes, drawn on a canvas by the app (no third-party artwork). The still
 * parts are drawn once per size; only the moving parts are redrawn, at most 30 times a second.
 */

export interface Scene {
  resize(width: number, height: number, ground: number): void
  /** Draw one frame; t is in seconds. */
  draw(ctx: CanvasRenderingContext2D, t: number): void
}

/** Same random numbers every time, so stars and grass don't jump around after a resize. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function gradient(ctx: CanvasRenderingContext2D, y0: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1)
  for (const [o, c] of stops) g.addColorStop(o, c)
  return g
}

function hills(ctx: CanvasRenderingContext2D, w: number, base: number, amp: number, color: string, phase: number): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(0, base)
  for (let x = 0; x <= w; x += 20) ctx.lineTo(x, base - amp * (0.6 + 0.4 * Math.sin(x / (w / 3) + phase)) * (0.7 + 0.3 * Math.sin(x / 97 + phase * 2)))
  ctx.lineTo(w, base + 4000)
  ctx.lineTo(0, base + 4000)
  ctx.closePath()
  ctx.fill()
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(x, y, 60 * s, 22 * s, 0, 0, Math.PI * 2)
  ctx.ellipse(x - 35 * s, y + 4 * s, 34 * s, 18 * s, 0, 0, Math.PI * 2)
  ctx.ellipse(x + 30 * s, y - 12 * s, 38 * s, 24 * s, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** Draws the still background into its own canvas, and moving things on top each frame. */
abstract class Layered implements Scene {
  protected w = 1
  protected h = 1
  protected ground = 1
  private still: HTMLCanvasElement | OffscreenCanvas | null = null
  resize(width: number, height: number, ground: number): void {
    this.w = Math.max(1, width)
    this.h = Math.max(1, height)
    this.ground = ground
    const c = new OffscreenCanvas(this.w, this.h)
    const ctx = c.getContext('2d') as unknown as CanvasRenderingContext2D | null
    if (ctx) this.drawStill(ctx)
    this.still = c
    this.setup()
  }
  draw(ctx: CanvasRenderingContext2D, t: number): void {
    if (this.still) ctx.drawImage(this.still as CanvasImageSource, 0, 0)
    this.drawMoving(ctx, t)
  }
  protected abstract drawStill(ctx: CanvasRenderingContext2D): void
  protected abstract drawMoving(ctx: CanvasRenderingContext2D, t: number): void
  protected setup(): void {}
}

class Meadow extends Layered {
  private blades: { x: number; h: number; lean: number; color: string }[] = []
  protected drawStill(ctx: CanvasRenderingContext2D): void {
    const { w, h, ground } = this
    ctx.fillStyle = gradient(ctx, 0, ground, [
      [0, '#6ec3f4'],
      [1, '#d8f1ff'],
    ])
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(255, 241, 176, 0.9)'
    ctx.beginPath()
    ctx.arc(w * 0.82, h * 0.16, Math.min(w, h) * 0.06, 0, Math.PI * 2)
    ctx.fill()
    hills(ctx, w, ground - h * 0.12, h * 0.1, '#9fd18b', 0.4)
    hills(ctx, w, ground - h * 0.05, h * 0.07, '#7fbf6a', 2.1)
    ctx.fillStyle = gradient(ctx, ground - 10, h, [
      [0, '#6cae55'],
      [1, '#4d8a3d'],
    ])
    ctx.fillRect(0, ground - 10, w, h)
  }
  protected override setup(): void {
    const r = seeded(7)
    const n = Math.min(400, Math.round(this.w / 8))
    this.blades = Array.from({ length: n }, () => ({ x: r() * this.w, h: 8 + r() * 18, lean: r() * Math.PI * 2, color: r() < 0.5 ? '#5b9e47' : '#78b862' }))
  }
  protected drawMoving(ctx: CanvasRenderingContext2D, t: number): void {
    const { w, h } = this
    for (let i = 0; i < 3; i++) {
      const x = ((t * (6 + i * 3) + i * w * 0.4) % (w + 300)) - 150
      cloud(ctx, x, h * (0.12 + i * 0.07), 0.9 + i * 0.25, 'rgba(255,255,255,0.85)')
    }
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    for (const b of this.blades) {
      const sway = Math.sin(t * 1.3 + b.lean + b.x / 120) * 4
      ctx.strokeStyle = b.color
      ctx.beginPath()
      ctx.moveTo(b.x, this.ground + 6)
      ctx.quadraticCurveTo(b.x + sway / 2, this.ground + 6 - b.h / 2, b.x + sway, this.ground + 6 - b.h)
      ctx.stroke()
    }
  }
}

class Night extends Layered {
  private stars: { x: number; y: number; r: number; p: number }[] = []
  private flies: { x: number; y: number; p: number; s: number }[] = []
  protected drawStill(ctx: CanvasRenderingContext2D): void {
    const { w, h, ground } = this
    ctx.fillStyle = gradient(ctx, 0, ground, [
      [0, '#0a1030'],
      [1, '#2d3567'],
    ])
    ctx.fillRect(0, 0, w, h)
    const mx = w * 0.18
    const my = h * 0.18
    const mr = Math.min(w, h) * 0.055
    ctx.fillStyle = '#f4f1d0'
    ctx.beginPath()
    ctx.arc(mx, my, mr, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#0e1538'
    ctx.beginPath()
    ctx.arc(mx + mr * 0.45, my - mr * 0.2, mr * 0.9, 0, Math.PI * 2)
    ctx.fill()
    hills(ctx, w, ground - h * 0.08, h * 0.08, '#1c2448', 1.2)
    ctx.fillStyle = '#141b38'
    ctx.fillRect(0, ground - 8, w, h)
  }
  protected override setup(): void {
    const r = seeded(11)
    this.stars = Array.from({ length: Math.min(320, Math.round((this.w * this.h) / 9000)) }, () => ({
      x: r() * this.w,
      y: r() * this.ground * 0.8,
      r: 0.5 + r() * 1.4,
      p: r() * 6.28,
    }))
    this.flies = Array.from({ length: 18 }, () => ({ x: r() * this.w, y: this.ground - 20 - r() * this.h * 0.2, p: r() * 6.28, s: 0.3 + r() * 0.6 }))
  }
  protected drawMoving(ctx: CanvasRenderingContext2D, t: number): void {
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(255,255,240,${0.45 + 0.45 * Math.sin(t * 1.7 + s.p)})`
      ctx.fillRect(s.x, s.y, s.r, s.r)
    }
    for (const f of this.flies) {
      const x = f.x + Math.sin(t * f.s + f.p) * 40
      const y = f.y + Math.cos(t * f.s * 1.3 + f.p) * 18
      const a = 0.35 + 0.35 * Math.sin(t * 2.2 + f.p)
      ctx.fillStyle = `rgba(214,255,120,${a})`
      ctx.beginPath()
      ctx.arc(x, y, 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

class Beach extends Layered {
  protected drawStill(ctx: CanvasRenderingContext2D): void {
    const { w, h } = this
    const sea = h * 0.55
    ctx.fillStyle = gradient(ctx, 0, sea, [
      [0, '#7cc8f2'],
      [1, '#e3f6ff'],
    ])
    ctx.fillRect(0, 0, w, sea)
    ctx.fillStyle = gradient(ctx, sea, this.shore, [
      [0, '#2f8fc2'],
      [1, '#5fc0d8'],
    ])
    ctx.fillRect(0, sea, w, this.shore - sea)
    ctx.fillStyle = gradient(ctx, this.shore, h, [
      [0, '#f1dca7'],
      [1, '#e0c385'],
    ])
    ctx.fillRect(0, this.shore, w, h - this.shore)
  }
  private get shore(): number {
    return Math.min(this.ground - 30, this.h * 0.78)
  }
  protected drawMoving(ctx: CanvasRenderingContext2D, t: number): void {
    const { w, h } = this
    const sea = h * 0.55
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'
    ctx.lineWidth = 2
    for (let i = 1; i <= 4; i++) {
      const y = sea + ((this.shore - sea) * i) / 5
      ctx.beginPath()
      for (let x = 0; x <= w; x += 16) {
        const yy = y + Math.sin(x / 60 + t * (0.8 + i * 0.2) + i) * 2.5
        if (x === 0) ctx.moveTo(x, yy)
        else ctx.lineTo(x, yy)
      }
      ctx.stroke()
    }
    // Foam washing up and back.
    const reach = 8 + 10 * (0.5 + 0.5 * Math.sin(t * 0.7))
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.beginPath()
    ctx.moveTo(0, this.shore - 2)
    for (let x = 0; x <= w; x += 16) ctx.lineTo(x, this.shore + reach + Math.sin(x / 45 + t) * 3)
    ctx.lineTo(w, this.shore - 2)
    ctx.closePath()
    ctx.fill()
    cloud(ctx, ((t * 5) % (w + 300)) - 150, h * 0.14, 1.1, 'rgba(255,255,255,0.9)')
  }
}

class Snow extends Layered {
  private flakes: { x: number; y: number; r: number; s: number; p: number }[] = []
  protected drawStill(ctx: CanvasRenderingContext2D): void {
    const { w, h, ground } = this
    ctx.fillStyle = gradient(ctx, 0, ground, [
      [0, '#9fb2c8'],
      [1, '#e4ebf3'],
    ])
    ctx.fillRect(0, 0, w, h)
    hills(ctx, w, ground - h * 0.1, h * 0.09, '#f3f6fa', 0.8)
    ctx.fillStyle = '#fbfcfe'
    ctx.fillRect(0, ground - 8, w, h)
  }
  protected override setup(): void {
    const r = seeded(5)
    this.flakes = Array.from({ length: Math.min(260, Math.round((this.w * this.h) / 9000)) }, () => ({
      x: r() * this.w,
      y: r() * this.h,
      r: 1 + r() * 2.6,
      s: 18 + r() * 40,
      p: r() * 6.28,
    }))
  }
  protected drawMoving(ctx: CanvasRenderingContext2D, t: number): void {
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    for (const f of this.flakes) {
      const y = (f.y + t * f.s) % (this.h + 10)
      const x = f.x + Math.sin(t * 0.6 + f.p) * 12
      ctx.beginPath()
      ctx.arc(x, y, f.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

class Room extends Layered {
  private get win(): { x: number; y: number; w: number; h: number } {
    return { x: this.w * 0.58, y: this.h * 0.12, w: this.w * 0.26, h: this.h * 0.36 }
  }
  protected drawStill(ctx: CanvasRenderingContext2D): void {
    const { w, h, ground } = this
    const floor = ground - h * 0.16
    ctx.fillStyle = '#efe2cf'
    ctx.fillRect(0, 0, w, floor)
    ctx.fillStyle = 'rgba(0,0,0,0.035)'
    for (let x = 0; x < w; x += 48) ctx.fillRect(x, 0, 18, floor)
    ctx.fillStyle = gradient(ctx, floor, h, [
      [0, '#b07b4f'],
      [1, '#8d5f3a'],
    ])
    ctx.fillRect(0, floor, w, h - floor)
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'
    for (let y = floor + 22; y < h; y += 22) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
    ctx.fillStyle = '#c95d5d'
    ctx.beginPath()
    ctx.ellipse(w * 0.4, ground + 4, w * 0.22, h * 0.05, 0, 0, Math.PI * 2)
    ctx.fill()
    const wi = this.win
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(wi.x - 8, wi.y - 8, wi.w + 16, wi.h + 16)
    // A plant in the corner.
    ctx.fillStyle = '#8a5a3c'
    ctx.fillRect(w * 0.08, floor - h * 0.08, w * 0.05, h * 0.1)
    ctx.fillStyle = '#4f8f4a'
    for (let i = 0; i < 5; i++) {
      ctx.beginPath()
      ctx.ellipse(w * 0.105 + (i - 2) * w * 0.012, floor - h * 0.13, w * 0.012, h * 0.06, (i - 2) * 0.35, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  protected drawMoving(ctx: CanvasRenderingContext2D, t: number): void {
    const wi = this.win
    ctx.save()
    ctx.beginPath()
    ctx.rect(wi.x, wi.y, wi.w, wi.h)
    ctx.clip()
    ctx.fillStyle = gradient(ctx, wi.y, wi.y + wi.h, [
      [0, '#79c3ee'],
      [1, '#d6efff'],
    ])
    ctx.fillRect(wi.x, wi.y, wi.w, wi.h)
    cloud(ctx, wi.x + ((t * 8) % (wi.w + 200)) - 100, wi.y + wi.h * 0.35, 0.7, 'rgba(255,255,255,0.9)')
    ctx.restore()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(wi.x + wi.w / 2 - 3, wi.y, 6, wi.h)
    ctx.fillRect(wi.x, wi.y + wi.h / 2 - 3, wi.w, 6)
    // Sunlight from the window, gently shifting.
    ctx.fillStyle = `rgba(255,236,170,${0.1 + 0.04 * Math.sin(t * 0.4)})`
    ctx.beginPath()
    ctx.moveTo(wi.x, wi.y + wi.h)
    ctx.lineTo(wi.x + wi.w, wi.y + wi.h)
    ctx.lineTo(wi.x + wi.w * 0.6, this.ground + 10)
    ctx.lineTo(wi.x - wi.w * 0.7, this.ground + 10)
    ctx.closePath()
    ctx.fill()
  }
}

export function createScene(id: EnvironmentId): Scene {
  switch (id) {
    case 'night':
      return new Night()
    case 'beach':
      return new Beach()
    case 'snow':
      return new Snow()
    case 'room':
      return new Room()
    default:
      return new Meadow()
  }
}
