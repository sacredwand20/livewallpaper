import { StrokeDetector, maskHit } from '@mypet/desktop-overlay'
import type { InteractionMode, OverlayInit } from '@mypet/shared-types'
import { PetPlayer } from './player'
import { createDomRenderer, createPixiRenderer, type PetRenderer } from './renderers'

const host = window.petHost
const stage = document.getElementById('stage') as HTMLElement
const WHEEL_STEP_MS = 70

async function start(): Promise<void> {
  const init: OverlayInit = await host.init()
  document.title = init.name

  let renderer: PetRenderer
  try {
    renderer = await createPixiRenderer(stage)
  } catch (err) {
    console.warn('WebGL unavailable, using basic renderer', err)
    renderer = createDomRenderer(stage)
  }
  document.body.dataset.renderer = renderer.kind

  const player = new PetPlayer(renderer, { model: init.model, scale: init.scale, opacity: init.opacity })
  player.setPerformance(init.perf)
  document.body.dataset.preset = init.perf.preset
  document.body.dataset.fps = String(player.drawFps)
  await player.setModel(init.model)
  document.body.dataset.asset = player.currentKey
  window.addEventListener('resize', () => player.redraw())

  let interaction: InteractionMode = init.interaction
  let hovering = false
  let dragging = false
  let lastWheel = 0
  const strokes = new StrokeDetector()

  const setHover = (over: boolean): void => {
    if (over === hovering) return
    hovering = over
    strokes.reset()
    document.body.classList.toggle('over-pet', over)
    host.setHover(over)
  }
  const hits = (e: MouseEvent): boolean => interaction === 'interactive' && player.hits({ x: e.clientX, y: e.clientY }, maskHit)
  const endDrag = (): void => {
    if (!dragging) return
    dragging = false
    document.body.classList.remove('dragging')
    host.dragEnd()
  }

  // In interactive mode the main process forwards mouse moves even while clicks pass through,
  // so the pet can claim the mouse only when it is over a visible pixel.
  window.addEventListener('mousemove', (e) => {
    if (dragging) return
    setHover(hits(e))
    // Stroking the mouse back and forth over the pet counts as petting it.
    if (hovering && e.buttons === 0 && strokes.feed(e.clientX, e.timeStamp)) host.petted()
  })
  document.addEventListener('mouseleave', () => {
    if (!dragging) setHover(false)
  })
  window.addEventListener('blur', endDrag)

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !hits(e)) return
    e.preventDefault()
    try {
      document.body.setPointerCapture(e.pointerId)
    } catch {
      // Capture is best effort; the main process also ends the drag if the window loses focus.
    }
    dragging = true
    document.body.classList.add('dragging')
    host.dragStart()
  })
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
  document.body.addEventListener('lostpointercapture', endDrag)

  window.addEventListener('dblclick', (e) => {
    if (hits(e)) host.poke()
  })

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    if (hits(e)) host.contextMenu()
  })

  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (!hits(e) || e.deltaY === 0) return
      const now = performance.now()
      if (now - lastWheel < WHEEL_STEP_MS) return
      lastWheel = now
      host.wheelResize(e.deltaY < 0 ? 1 : -1)
    },
    { passive: false },
  )

  host.onUpdate((update) => {
    if (update.name) document.title = update.name
    if (update.opacity !== undefined) player.setOpacity(update.opacity)
    if (update.scale !== undefined) player.setScale(update.scale)
    if (update.model) void player.setModel(update.model).then(() => (document.body.dataset.asset = player.currentKey))
    if (update.play) {
      document.body.dataset.behavior = update.play.behavior
      void player.play(update.play.behavior, update.play.facing, update.play.once).then(() => {
        document.body.dataset.asset = player.currentKey
      })
    }
    if (update.moving !== undefined) document.body.dataset.moving = String(update.moving)
    if (update.effect === 'hearts') showHearts(player.rect)
    if (update.sound) playSound(update.sound.url, update.sound.volume)
    if (update.paused !== undefined) renderer.setPaused(update.paused)
    if (update.maxFps !== undefined) renderer.setMaxFps(update.maxFps)
    if (update.perf) {
      player.setPerformance(update.perf)
      document.body.dataset.preset = update.perf.preset
    }
    document.body.dataset.fps = String(player.drawFps)
    if (update.interaction !== undefined) {
      interaction = update.interaction
      if (interaction === 'click-through') {
        endDrag()
        hovering = false
        document.body.classList.remove('over-pet')
      }
    }
  })

  // Tell the main process to show the window once the first frame is on screen.
  requestAnimationFrame(() => requestAnimationFrame(() => host.ready()))
}

let audio: HTMLAudioElement | null = null

/** One of the pet's own sounds (only one at a time). */
function playSound(url: string, volume: number): void {
  audio?.pause()
  audio = new Audio(url)
  audio.volume = Math.min(1, Math.max(0, volume))
  document.body.dataset.sound = url.split('/').pop() ?? ''
  void audio.play().catch(() => undefined)
}

const SVG = 'http://www.w3.org/2000/svg'
const HEART = 'M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.4 5c2 0 3.6 1.1 4.6 2.7h2C14 6.1 15.6 5 17.6 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z'

/** A few hearts float up from the pet's head (when it's petted). */
function showHearts(rect: { x: number; y: number; width: number; height: number }): void {
  if (rect.width <= 0 || document.querySelectorAll('.heart').length > 6) return
  for (let i = 0; i < 3; i++) {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('class', 'heart')
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', HEART)
    svg.appendChild(path)
    const size = Math.max(14, Math.min(26, rect.width * 0.12))
    svg.style.width = svg.style.height = `${size}px`
    svg.style.left = `${rect.x + rect.width * (0.3 + 0.2 * i) - size / 2}px`
    svg.style.top = `${rect.y + rect.height * 0.15}px`
    svg.style.animationDelay = `${i * 180}ms`
    svg.addEventListener('animationend', () => svg.remove())
    document.body.appendChild(svg)
  }
  document.body.dataset.effect = 'hearts'
  setTimeout(() => {
    if (!document.querySelector('.heart')) delete document.body.dataset.effect
  }, 2000)
}

start().catch((err) => console.error('Pet window failed to start', err))
