import { StrokeDetector, maskHit } from '@mypet/desktop-overlay'
import type { PerformanceProfile, WallpaperInit, WallpaperPetState, WallpaperScene } from '@mypet/shared-types'
import { PetPlayer } from '../pet/player'
import { createDomRenderer, type PetRenderer } from '../pet/renderers'
import { createScene, type Scene } from './scenes'

const host = window.wallpaperHost
const bg = document.getElementById('background') as HTMLElement
const petsLayer = document.getElementById('pets') as HTMLElement
let FRAME_MS = 1000 / 30
let perf: PerformanceProfile | null = null

function setPerformance(p: PerformanceProfile): void {
  perf = p
  FRAME_MS = 1000 / Math.min(60, Math.max(1, p.wallpaperFps))
  document.body.dataset.preset = p.preset
  for (const pet of pets.values()) pet.player.setPerformance(p)
}

interface LivePet {
  state: WallpaperPetState
  box: HTMLElement
  renderer: PetRenderer
  player: PetPlayer
}

const pets = new Map<string, LivePet>()
let paused = false
let interactive = true
let scene: WallpaperScene | null = null
let drawn: { scene: Scene; canvas: HTMLCanvasElement; raf: number } | null = null
let video: HTMLVideoElement | null = null

// ---- the background ------------------------------------------------------------------------------

function showScene(next: WallpaperScene): void {
  const same = scene && scene.kind === next.kind && scene.environment === next.environment && scene.url === next.url
  scene = next
  document.body.dataset.kind = next.kind
  bg.style.backgroundColor = next.color
  if (same) {
    if (next.kind !== 'environment') applyFit(next)
    else sizeCanvas()
    return
  }
  stopDrawing()
  video = null
  bg.replaceChildren()
  if (next.kind === 'environment' && next.environment) {
    const canvas = document.createElement('canvas')
    bg.appendChild(canvas)
    drawn = { scene: createScene(next.environment), canvas, raf: 0 }
    document.body.dataset.environment = next.environment
    sizeCanvas()
    startDrawing()
  } else if (next.kind === 'image' && next.url) {
    const img = document.createElement('img')
    img.alt = ''
    img.src = next.url
    img.addEventListener('load', () => (document.body.dataset.loaded = 'true'))
    img.addEventListener('error', () => (document.body.dataset.loaded = 'error'))
    bg.appendChild(img)
  } else if (next.kind === 'video' && next.url) {
    const v = document.createElement('video')
    v.muted = true
    v.loop = true
    v.playsInline = true
    v.autoplay = !paused
    v.src = next.url
    v.addEventListener('loadeddata', () => (document.body.dataset.loaded = 'true'))
    v.addEventListener('error', () => (document.body.dataset.loaded = 'error'))
    bg.appendChild(v)
    video = v
  }
  if (next.kind !== 'environment') {
    delete document.body.dataset.environment
    applyFit(next)
  }
}

function applyFit(s: WallpaperScene): void {
  const el = bg.firstElementChild as HTMLElement | null
  if (el) el.style.objectFit = s.fit
}

function sizeCanvas(): void {
  if (!drawn || !scene) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = window.innerWidth
  const h = window.innerHeight
  drawn.canvas.width = Math.round(w * dpr)
  drawn.canvas.height = Math.round(h * dpr)
  drawn.scene.resize(w, h, scene.groundY)
  drawFrame(performance.now())
}

function drawFrame(now: number): void {
  if (!drawn) return
  const ctx = drawn.canvas.getContext('2d')
  if (!ctx) return
  const dpr = drawn.canvas.width / Math.max(1, window.innerWidth)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  drawn.scene.draw(ctx, now / 1000)
}

let lastDraw = 0
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

function startDrawing(): void {
  if (!drawn || paused || drawn.raf) return
  // With "reduce motion" on, the scene is drawn once and stays still.
  if (reducedMotion.matches) return drawFrame(performance.now())
  const loop = (now: number): void => {
    if (!drawn) return
    drawn.raf = requestAnimationFrame(loop)
    if (now - lastDraw < FRAME_MS - 1) return
    lastDraw = now
    drawFrame(now)
  }
  drawn.raf = requestAnimationFrame(loop)
}

function stopDrawing(): void {
  if (drawn?.raf) cancelAnimationFrame(drawn.raf)
  if (drawn) drawn.raf = 0
}

function setPaused(p: boolean): void {
  paused = p
  document.body.dataset.paused = String(p)
  if (p) {
    stopDrawing()
    video?.pause()
  } else {
    startDrawing()
    void video?.play().catch(() => {})
  }
  for (const pet of pets.values()) pet.renderer.setPaused(p)
}

// ---- pets ----------------------------------------------------------------------------------------

function placeBox(p: LivePet): void {
  const r = p.state.rect
  Object.assign(p.box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` })
}

async function setPets(list: WallpaperPetState[]): Promise<void> {
  const wanted = new Set(list.map((p) => p.id))
  for (const [id, p] of pets) {
    if (wanted.has(id)) continue
    p.player.dispose()
    p.renderer.destroy()
    p.box.remove()
    pets.delete(id)
  }
  for (const state of list) {
    const existing = pets.get(state.id)
    if (existing) {
      const modelChanged = JSON.stringify(existing.state.model) !== JSON.stringify(state.model)
      existing.state = state
      placeBox(existing)
      existing.player.setScale(state.scale)
      if (modelChanged) await existing.player.setModel(state.model)
      continue
    }
    const box = document.createElement('div')
    box.className = 'pet-box'
    box.dataset.petId = state.id
    box.title = state.name
    petsLayer.appendChild(box)
    const renderer = createDomRenderer(box)
    renderer.setPaused(paused)
    const player = new PetPlayer(renderer, { model: state.model, scale: state.scale, opacity: 1 })
    if (perf) player.setPerformance(perf)
    const p: LivePet = { state, box, renderer, player }
    pets.set(state.id, p)
    placeBox(p)
    await player.setModel(state.model)
  }
  document.body.dataset.pets = String(pets.size)
}

// ---- the mouse -------------------------------------------------------------------------------------

let hovered: string | null = null
let downOn: string | null = null
let downAt = 0
let lastDown = false
const strokes = new StrokeDetector()

function petAt(x: number, y: number): string | null {
  const list = [...pets.values()].reverse()
  for (const p of list) {
    const r = p.state.rect
    if (x < r.x || y < r.y || x > r.x + r.width || y > r.y + r.height) continue
    if (p.player.hits({ x: x - r.x, y: y - r.y }, maskHit)) return p.state.id
  }
  return null
}

/** The mouse moved or clicked, from the page itself (preview) or forwarded (live wallpaper). */
function pointer(x: number, y: number, down: boolean, t: number): void {
  if (!interactive) return
  const over = petAt(x, y)
  if (over !== hovered) {
    if (hovered) host.hover(hovered, false)
    hovered = over
    strokes.reset()
    if (over) host.hover(over, true)
    document.body.classList.toggle('over-pet', !!over)
  }
  if (over && !down && strokes.feed(x, t)) host.petted(over)
  if (down && !lastDown) {
    downOn = over
    downAt = t
  } else if (!down && lastDown) {
    // A click on a pet (not a drag across the desktop) gets its attention.
    if (over && over === downOn && t - downAt < 600) host.poke(over)
    downOn = null
  }
  lastDown = down
}

function pointerGone(): void {
  if (hovered) host.hover(hovered, false)
  hovered = null
  lastDown = false
  downOn = null
  document.body.classList.remove('over-pet')
}

window.addEventListener('pointermove', (e) => pointer(e.clientX, e.clientY, (e.buttons & 1) === 1, e.timeStamp))
window.addEventListener('pointerdown', (e) => e.button === 0 && pointer(e.clientX, e.clientY, true, e.timeStamp))
window.addEventListener('pointerup', (e) => e.button === 0 && pointer(e.clientX, e.clientY, false, e.timeStamp))
document.addEventListener('mouseleave', pointerGone)
window.addEventListener('contextmenu', (e) => e.preventDefault())

// ---- hearts ----------------------------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg'
const HEART = 'M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.4 5c2 0 3.6 1.1 4.6 2.7h2C14 6.1 15.6 5 17.6 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z'

function hearts(p: LivePet): void {
  const r = p.player.rect
  const box = p.state.rect
  if (r.width <= 0 || document.querySelectorAll('.heart').length > 12) return
  for (let i = 0; i < 3; i++) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('class', 'heart')
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', HEART)
    svg.appendChild(path)
    const size = Math.max(14, Math.min(26, r.width * 0.12))
    svg.style.width = svg.style.height = `${size}px`
    svg.style.left = `${box.x + r.x + r.width * (0.3 + 0.2 * i) - size / 2}px`
    svg.style.top = `${box.y + r.y + r.height * 0.15}px`
    svg.style.animationDelay = `${i * 180}ms`
    svg.addEventListener('animationend', () => svg.remove())
    petsLayer.appendChild(svg)
  }
  document.body.dataset.effect = 'hearts'
  setTimeout(() => {
    if (!document.querySelector('.heart')) delete document.body.dataset.effect
  }, 2000)
}

// ---- start -----------------------------------------------------------------------------------------

async function start(): Promise<void> {
  const init: WallpaperInit = await host.init()
  document.body.dataset.preview = String(init.preview)
  document.getElementById('preview-note')?.toggleAttribute('hidden', !init.preview)
  interactive = init.interactive
  setPerformance(init.perf)
  setPaused(init.paused)
  showScene(init.scene)
  await setPets(init.pets)
  window.addEventListener('resize', sizeCanvas)

  host.onUpdate((u) => {
    if (u.paused !== undefined) setPaused(u.paused)
    if (u.perf) setPerformance(u.perf)
    if (u.interactive !== undefined) {
      interactive = u.interactive
      if (!interactive) pointerGone()
    }
    if (u.scene) showScene(u.scene)
    if (u.pets) void setPets(u.pets)
    if (u.pointer !== undefined) {
      if (u.pointer) pointer(u.pointer.x, u.pointer.y, u.pointer.down, performance.now())
      else pointerGone()
    }
    const pu = u.pet
    const p = pu ? pets.get(pu.id) : undefined
    if (pu && p) {
      if (pu.x !== undefined) {
        p.state.rect = { ...p.state.rect, x: pu.x }
        placeBox(p)
      }
      if (pu.moving !== undefined) p.box.dataset.moving = String(pu.moving)
      if (pu.play) {
        p.box.dataset.behavior = pu.play.behavior
        void p.player.play(pu.play.behavior, pu.play.facing, pu.play.once)
      }
      if (pu.effect === 'hearts') hearts(p)
    }
  })
  requestAnimationFrame(() => requestAnimationFrame(() => host.ready()))
}

start().catch((err) => console.error('Wallpaper failed to start', err))
