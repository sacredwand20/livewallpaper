import { maskHit } from '@mypet/desktop-overlay'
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
  await player.setModel(init.model)
  document.body.dataset.asset = player.currentKey
  window.addEventListener('resize', () => player.redraw())

  let interaction: InteractionMode = init.interaction
  let hovering = false
  let dragging = false
  let lastWheel = 0

  const setHover = (over: boolean): void => {
    if (over === hovering) return
    hovering = over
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
    if (!dragging) setHover(hits(e))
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
      void player.play(update.play.behavior, update.play.facing, update.play.once).then(() => {
        document.body.dataset.asset = player.currentKey
      })
    }
    if (update.paused !== undefined) renderer.setPaused(update.paused)
    if (update.maxFps !== undefined) renderer.setMaxFps(update.maxFps)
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

start().catch((err) => console.error('Pet window failed to start', err))
