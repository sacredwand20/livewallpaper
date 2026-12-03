import { PET_WINDOW_MARGIN, createAlphaMask, imageRectInWindow, pointHitsPet, type AlphaMask } from '@mypet/desktop-overlay'
import type { InteractionMode, OverlayInit, Rect } from '@mypet/shared-types'
import { createDomRenderer, createPixiRenderer, type PetRenderer } from './renderers'

const host = window.petHost
const stage = document.getElementById('stage') as HTMLElement
const WHEEL_STEP_MS = 70

async function loadImage(url: string): Promise<{ bitmap: ImageBitmap; mask: AlphaMask }> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Could not load pet image (${res.status})`)
  const bitmap = await createImageBitmap(await res.blob())
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('2D canvas unavailable')
  ctx.drawImage(bitmap, 0, 0)
  const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
  return { bitmap, mask: createAlphaMask(pixels, bitmap.width, bitmap.height) }
}

async function start(): Promise<void> {
  const init: OverlayInit = await host.init()
  document.title = init.name
  const { bitmap, mask } = await loadImage(init.imageUrl)
  const imageSize = { width: bitmap.width, height: bitmap.height }

  let renderer: PetRenderer
  try {
    renderer = await createPixiRenderer(stage, bitmap)
  } catch (err) {
    console.warn('WebGL unavailable, using basic renderer', err)
    renderer = createDomRenderer(stage, init.imageUrl)
  }
  document.body.dataset.renderer = renderer.kind

  let rect: Rect = { x: 0, y: 0, width: 0, height: 0 }
  const layout = (): void => {
    rect = imageRectInWindow(imageSize, { width: window.innerWidth, height: window.innerHeight }, PET_WINDOW_MARGIN)
    renderer.layout(rect)
  }
  layout()
  window.addEventListener('resize', layout)
  renderer.setOpacity(init.opacity)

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
  const hits = (e: MouseEvent): boolean => interaction === 'interactive' && pointHitsPet(mask, rect, { x: e.clientX, y: e.clientY })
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
    if (update.opacity !== undefined) renderer.setOpacity(update.opacity)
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
