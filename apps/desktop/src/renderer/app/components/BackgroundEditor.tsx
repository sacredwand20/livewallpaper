import { useCallback, useEffect, useRef, useState } from 'react'
import { Eraser, Hand, Maximize, Minus, Paintbrush, Plus, Redo2, RotateCcw, Undo2 } from 'lucide-react'
import type { PoseInfo } from '@mypet/shared-types'
import { loadBitmap } from '../hooks'
import { friendlyError } from '../state'
import { BACKDROPS, Button, Segmented, cx, type Backdrop } from '../ui'

type Tool = 'erase' | 'restore' | 'pan'
const MAX_UNDO = 15

interface View {
  z: number
  ox: number
  oy: number
}

/** Mask pixels live in the alpha channel of a white canvas: 255 = keep, 0 = removed. */
function maskFromGray(bmp: ImageBitmap, w: number, h: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D
  ctx.drawImage(bmp, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] as number
    d[i] = 255
    d[i + 1] = 255
    d[i + 2] = 255
    d[i + 3] = v
  }
  ctx.putImageData(img, 0, 0)
  return c
}

function alphaSnapshot(c: OffscreenCanvas): Uint8Array {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D
  const d = ctx.getImageData(0, 0, c.width, c.height).data
  const out = new Uint8Array(c.width * c.height)
  for (let i = 0, j = 3; i < out.length; i++, j += 4) out[i] = d[j] as number
  return out
}

function restoreSnapshot(c: OffscreenCanvas, alpha: Uint8Array): void {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D
  const img = ctx.createImageData(c.width, c.height)
  const d = img.data
  for (let i = 0, j = 0; i < alpha.length; i++, j += 4) {
    d[j] = 255
    d[j + 1] = 255
    d[j + 2] = 255
    d[j + 3] = alpha[i] as number
  }
  ctx.putImageData(img, 0, 0)
}

/** Grayscale PNG of the mask, the format the processing worker reads. */
export async function exportMaskPng(c: OffscreenCanvas): Promise<Uint8Array> {
  const alpha = alphaSnapshot(c)
  const out = new OffscreenCanvas(c.width, c.height)
  const ctx = out.getContext('2d') as OffscreenCanvasRenderingContext2D
  const img = ctx.createImageData(c.width, c.height)
  const d = img.data
  for (let i = 0, j = 0; i < alpha.length; i++, j += 4) {
    const v = alpha[i] as number
    d[j] = v
    d[j + 1] = v
    d[j + 2] = v
    d[j + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  const blob = await out.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Touch up the automatic background removal by hand: erase leftover background, or paint back
 * fur the model removed. Saving writes a real mask that the cut-out is rebuilt from.
 */
export function BackgroundEditor({ pose, onSave, onCancel }: { pose: PoseInfo; onSave: (png: Uint8Array) => Promise<void>; onCancel: () => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const src = useRef<ImageBitmap | null>(null)
  const mask = useRef<OffscreenCanvas | null>(null)
  const composite = useRef<OffscreenCanvas | null>(null)
  const view = useRef<View>({ z: 1, ox: 0, oy: 0 })
  const undo = useRef<Uint8Array[]>([])
  const redo = useRef<Uint8Array[]>([])
  const stroke = useRef<{ x: number; y: number; panning: boolean; sx?: number; sy?: number } | null>(null)
  const cursor = useRef<{ x: number; y: number } | null>(null)
  const frame = useRef(0)
  const dirtyMask = useRef(true)

  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('erase')
  const [size, setSize] = useState(40)
  const [softness, setSoftness] = useState(0.5)
  const [backdrop, setBackdrop] = useState<Backdrop>('checker')
  const [ghost, setGhost] = useState(true)
  const [compare, setCompare] = useState(false)
  const [history, setHistory] = useState({ undo: 0, redo: 0 })
  const [saving, setSaving] = useState(false)
  const [changed, setChanged] = useState(false)
  const [spaceDown, setSpaceDown] = useState(false)

  const settings = useRef({ tool, size, softness, backdrop, ghost, compare, spaceDown })
  settings.current = { tool, size, softness, backdrop, ghost, compare, spaceDown }

  const W = pose.sourceWidth
  const H = pose.sourceHeight

  const draw = useCallback(() => {
    frame.current = 0
    const cv = canvas.current
    const s = src.current
    const m = mask.current
    if (!cv || !s || !m) return
    const ctx = cv.getContext('2d') as CanvasRenderingContext2D
    const dpr = window.devicePixelRatio || 1
    const cw = cv.width / dpr
    const ch = cv.height / dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const st = settings.current
    // Backdrop
    if (st.backdrop === 'checker') {
      const size = 12
      for (let y = 0; y < ch; y += size)
        for (let x = 0; x < cw; x += size) {
          ctx.fillStyle = (x / size + y / size) % 2 === 0 ? '#ece4da' : '#faf6f1'
          ctx.fillRect(x, y, size, size)
        }
    } else {
      ctx.fillStyle = st.backdrop === 'light' ? '#f7f3ee' : '#26221f'
      ctx.fillRect(0, 0, cw, ch)
    }
    const v = view.current
    ctx.save()
    ctx.translate(v.ox, v.oy)
    ctx.scale(v.z, v.z)
    ctx.imageSmoothingQuality = 'high'
    if (st.compare) {
      ctx.drawImage(s, 0, 0)
    } else {
      if (dirtyMask.current || !composite.current) {
        composite.current ??= new OffscreenCanvas(W, H)
        const cc = composite.current.getContext('2d') as OffscreenCanvasRenderingContext2D
        cc.globalCompositeOperation = 'source-over'
        cc.clearRect(0, 0, W, H)
        cc.drawImage(s, 0, 0)
        cc.globalCompositeOperation = 'destination-in'
        cc.drawImage(m, 0, 0)
        cc.globalCompositeOperation = 'source-over'
        dirtyMask.current = false
      }
      if (st.ghost) {
        ctx.globalAlpha = 0.22
        ctx.drawImage(s, 0, 0)
        ctx.globalAlpha = 1
      }
      ctx.drawImage(composite.current, 0, 0)
    }
    ctx.restore()
    // Brush outline
    const c = cursor.current
    if (c && st.tool !== 'pan' && !st.spaceDown) {
      ctx.beginPath()
      ctx.arc(c.x, c.y, st.size / 2, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.strokeStyle = 'rgba(0,0,0,0.7)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }, [W, H])

  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw)
  }, [draw])

  const fit = useCallback(() => {
    const cv = canvas.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    const cw = cv.width / dpr
    const ch = cv.height / dpr
    const z = Math.min(cw / W, ch / H) * 0.95
    view.current = { z, ox: (cw - W * z) / 2, oy: (ch - H * z) / 2 }
    schedule()
  }, [W, H, schedule])

  // Load the photo and its current mask.
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        if (!pose.sourceUrl || !pose.maskUrl) throw new Error('This photo has no editable mask.')
        const [s, m] = await Promise.all([loadBitmap(pose.sourceUrl), loadBitmap(pose.maskUrl)])
        if (!alive) return
        src.current = s
        mask.current = maskFromGray(m, W, H)
        m.close()
        dirtyMask.current = true
        setLoaded(true)
      } catch (err) {
        if (alive) setError(friendlyError(err))
      }
    })()
    return () => {
      alive = false
      src.current?.close()
    }
  }, [pose.sourceUrl, pose.maskUrl, W, H])

  // Keep the canvas the size of its box.
  useEffect(() => {
    const el = wrap.current
    const cv = canvas.current
    if (!el || !cv || !loaded) return
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1
      cv.width = Math.max(1, Math.round(el.clientWidth * dpr))
      cv.height = Math.max(1, Math.round(el.clientHeight * dpr))
      cv.style.width = `${el.clientWidth}px`
      cv.style.height = `${el.clientHeight}px`
      fit()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [loaded, fit])

  useEffect(schedule, [backdrop, ghost, compare, tool, size, schedule])

  const pushUndo = (): void => {
    if (!mask.current) return
    undo.current.push(alphaSnapshot(mask.current))
    if (undo.current.length > MAX_UNDO) undo.current.shift()
    redo.current = []
    setHistory({ undo: undo.current.length, redo: 0 })
  }

  const stepHistory = useCallback(
    (from: 'undo' | 'redo') => {
      const m = mask.current
      if (!m) return
      const a = from === 'undo' ? undo.current : redo.current
      const b = from === 'undo' ? redo.current : undo.current
      const snap = a.pop()
      if (!snap) return
      b.push(alphaSnapshot(m))
      restoreSnapshot(m, snap)
      dirtyMask.current = true
      setChanged(true)
      setHistory({ undo: undo.current.length, redo: redo.current.length })
      schedule()
    },
    [schedule],
  )

  const toImage = (x: number, y: number): { x: number; y: number } => {
    const v = view.current
    return { x: (x - v.ox) / v.z, y: (y - v.oy) / v.z }
  }

  const stamp = (p: { x: number; y: number }): void => {
    const m = mask.current
    if (!m) return
    const st = settings.current
    const ctx = m.getContext('2d') as OffscreenCanvasRenderingContext2D
    const r = st.size / 2 / view.current.z
    ctx.globalCompositeOperation = st.tool === 'erase' ? 'destination-out' : 'source-over'
    if (st.softness < 0.02) {
      // A hard brush. (A radial gradient with equal radii would paint nothing at all.)
      ctx.fillStyle = '#fff'
    } else {
      const g = ctx.createRadialGradient(p.x, p.y, r * (1 - st.softness), p.x, p.y, r)
      g.addColorStop(0, 'rgba(255,255,255,1)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
    }
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
    dirtyMask.current = true
  }

  const line = (a: { x: number; y: number }, b: { x: number; y: number }): void => {
    const r = settings.current.size / 2 / view.current.z
    const dist = Math.hypot(b.x - a.x, b.y - a.y)
    const step = Math.max(0.5, r * 0.3)
    for (let t = step; t <= dist; t += step) stamp({ x: a.x + ((b.x - a.x) * t) / dist, y: a.y + ((b.y - a.y) * t) / dist })
    stamp(b)
  }

  const local = (e: React.PointerEvent | React.WheelEvent): { x: number; y: number } => {
    const r = (canvas.current as HTMLCanvasElement).getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const onPointerDown = (e: React.PointerEvent): void => {
    if (!loaded) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    const p = local(e)
    const panning = settings.current.tool === 'pan' || settings.current.spaceDown || e.button === 1
    if (panning) {
      stroke.current = { x: p.x, y: p.y, panning: true, sx: view.current.ox, sy: view.current.oy }
      return
    }
    if (e.button !== 0) return
    pushUndo()
    const ip = toImage(p.x, p.y)
    stamp(ip)
    stroke.current = { ...ip, panning: false }
    setChanged(true)
    schedule()
  }

  const onPointerMove = (e: React.PointerEvent): void => {
    const p = local(e)
    cursor.current = p
    const s = stroke.current
    if (s?.panning) {
      view.current = { ...view.current, ox: (s.sx ?? 0) + p.x - s.x, oy: (s.sy ?? 0) + p.y - s.y }
    } else if (s) {
      const ip = toImage(p.x, p.y)
      line(s, ip)
      stroke.current = { ...ip, panning: false }
    }
    schedule()
  }

  const endStroke = (): void => {
    stroke.current = null
  }

  const zoomAt = (p: { x: number; y: number }, factor: number): void => {
    const v = view.current
    const z = Math.max(0.05, Math.min(16, v.z * factor))
    const k = z / v.z
    view.current = { z, ox: p.x - (p.x - v.ox) * k, oy: p.y - (p.y - v.oy) * k }
    schedule()
  }

  const onWheel = (e: React.WheelEvent): void => {
    zoomAt(local(e), e.deltaY < 0 ? 1.15 : 1 / 1.15)
  }

  // Keyboard shortcuts.
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return
      const k = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault()
        stepHistory(e.shiftKey ? 'redo' : 'undo')
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault()
        stepHistory('redo')
      } else if (k === 'e') setTool('erase')
      else if (k === 'r') setTool('restore')
      else if (k === 'h') setTool('pan')
      else if (k === '[') setSize((s) => Math.max(4, Math.round(s / 1.25)))
      else if (k === ']') setSize((s) => Math.min(400, Math.round(s * 1.25)))
      else if (k === ' ') {
        e.preventDefault()
        setSpaceDown(true)
      }
    }
    const up = (e: KeyboardEvent): void => {
      if (e.key === ' ') setSpaceDown(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [stepHistory])

  const resetToAutomatic = async (): Promise<void> => {
    if (!pose.maskAutoUrl || !mask.current) return
    try {
      pushUndo()
      const auto = await loadBitmap(pose.maskAutoUrl)
      const fresh = maskFromGray(auto, W, H)
      auto.close()
      restoreSnapshot(mask.current, alphaSnapshot(fresh))
      dirtyMask.current = true
      setChanged(true)
      schedule()
    } catch (err) {
      setError(friendlyError(err))
    }
  }

  const save = async (): Promise<void> => {
    if (!mask.current) return
    setSaving(true)
    try {
      await onSave(await exportMaskPng(mask.current))
    } catch (err) {
      setError(friendlyError(err))
      setSaving(false)
    }
  }

  const toolButton = (t: Tool, label: string, Icon: typeof Eraser, key: string) => (
    <button
      type="button"
      aria-pressed={tool === t}
      title={`${label} (${key})`}
      onClick={() => setTool(t)}
      className={cx('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium', tool === t ? 'bg-accent text-accent-ink' : 'bg-soft text-ink hover:brightness-95')}
    >
      <Icon size={16} aria-hidden="true" />
      {label}
    </button>
  )

  return (
    <div className="flex h-[calc(100vh-230px)] max-h-[760px] min-h-[340px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {toolButton('erase', 'Erase', Eraser, 'E')}
        {toolButton('restore', 'Restore', Paintbrush, 'R')}
        {toolButton('pan', 'Move view', Hand, 'H')}
        <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
        <label className="flex items-center gap-2 text-sm">
          Brush
          <input type="range" min={4} max={400} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Brush size" className="w-28" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          Softness
          <input type="range" min={0} max={1} step={0.05} value={softness} onChange={(e) => setSoftness(Number(e.target.value))} aria-label="Brush softness" className="w-24" />
        </label>
        <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
        <Button variant="ghost" className="px-2" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.undo} onClick={() => stepHistory('undo')}>
          <Undo2 size={16} aria-hidden="true" />
        </Button>
        <Button variant="ghost" className="px-2" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!history.redo} onClick={() => stepHistory('redo')}>
          <Redo2 size={16} aria-hidden="true" />
        </Button>
        <Button variant="ghost" className="px-2" aria-label="Zoom out" onClick={() => zoomAt({ x: (canvas.current?.clientWidth ?? 0) / 2, y: (canvas.current?.clientHeight ?? 0) / 2 }, 1 / 1.25)}>
          <Minus size={16} aria-hidden="true" />
        </Button>
        <Button variant="ghost" className="px-2" aria-label="Zoom in" onClick={() => zoomAt({ x: (canvas.current?.clientWidth ?? 0) / 2, y: (canvas.current?.clientHeight ?? 0) / 2 }, 1.25)}>
          <Plus size={16} aria-hidden="true" />
        </Button>
        <Button variant="ghost" className="px-2" aria-label="Fit to window" onClick={fit}>
          <Maximize size={16} aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Segmented label="Background" size="sm" value={backdrop} options={BACKDROPS} onChange={setBackdrop} />
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} />
          Show removed areas faintly
        </label>
        <Button
          className="py-1.5"
          aria-pressed={compare}
          onPointerDown={() => setCompare(true)}
          onPointerUp={() => setCompare(false)}
          onPointerLeave={() => setCompare(false)}
          onKeyDown={(e) => e.key === 'Enter' && setCompare(true)}
          onKeyUp={() => setCompare(false)}
        >
          Hold to see original
        </Button>
        <Button variant="ghost" className="py-1.5" onClick={() => void resetToAutomatic()} disabled={!loaded}>
          <RotateCcw size={16} aria-hidden="true" />
          Reset to automatic result
        </Button>
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-line">
        {error && <p role="alert" className="absolute inset-x-0 top-0 z-10 bg-warn-soft p-2 text-sm">{error}</p>}
        {!loaded && !error && <p className="p-4 text-sm text-muted">Loading photo…</p>}
        <canvas
          ref={canvas}
          aria-label="Background editor. Use the Erase and Restore brushes to correct the cut-out."
          className={cx('block touch-none', tool === 'pan' || spaceDown ? 'cursor-grab' : 'cursor-none')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onPointerLeave={() => {
            cursor.current = null
            schedule()
          }}
          onWheel={onWheel}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted">Tip: scroll to zoom, hold Space to move the view, [ and ] change the brush size.</p>
        <div className="flex gap-2">
          <Button onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={!loaded || saving || !changed}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </div>
    </div>
  )
}
