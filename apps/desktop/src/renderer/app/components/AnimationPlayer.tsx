import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import type { LoopMode } from '@mypet/shared-types'
import { loadBitmap } from '../hooks'
import { backdropClass, cx, type Backdrop } from '../ui'

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Frame shown at a time (ms) for a loop mode, over `n` frames. Pure, so it can be reasoned about. */
export function frameAt(elapsedMs: number, fps: number, n: number, loopMode: LoopMode): number {
  if (n <= 1 || fps <= 0) return 0
  const raw = Math.floor((elapsedMs / 1000) * fps)
  if (loopMode === 'pingpong') {
    const period = 2 * n - 2
    const p = raw % period
    return p < n ? p : period - p
  }
  if (loopMode === 'once') return Math.min(raw, n - 1)
  return raw % n
}

/**
 * Plays an animation's frames in the app, on a backdrop with the ground line, the same way the
 * desktop pet plays them (speed, trim, loop mode, mirroring).
 */
export function AnimationPlayer({
  urls,
  fps,
  speed = 1,
  loopMode = 'loop',
  trimStart = 0,
  trimEnd = 0,
  flip = false,
  groundY,
  frameHeight,
  backdrop = 'checker',
  className,
  label,
  showControls = true,
}: {
  urls: string[]
  fps: number
  speed?: number
  loopMode?: LoopMode
  trimStart?: number
  trimEnd?: number
  flip?: boolean
  /** Ground line, in frame pixels from the top (omit to hide it). */
  groundY?: number
  frameHeight?: number
  backdrop?: Backdrop
  className?: string
  label: string
  showControls?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [frames, setFrames] = useState<ImageBitmap[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(() => !reducedMotion())
  const [shown, setShown] = useState(0)
  const key = urls.join('|')

  // Bitmaps on screen are closed only once they are replaced or the player goes away, never while
  // a draw might still use them.
  const shownFrames = useRef<ImageBitmap[] | null>(null)
  useEffect(() => {
    let cancelled = false
    let handedOver = false
    const loaded: ImageBitmap[] = []
    setError(null)
    void (async () => {
      try {
        for (const u of urls) {
          const b = await loadBitmap(u)
          if (cancelled) {
            b.close()
            return
          }
          loaded.push(b)
        }
        if (cancelled) return
        handedOver = true
        const previous = shownFrames.current
        shownFrames.current = loaded
        setFrames(loaded)
        // Let the next draw switch over before the old frames are released.
        if (previous) requestAnimationFrame(() => previous.forEach((b) => b.close()))
      } catch {
        if (!cancelled) setError('The frames could not be loaded.')
      }
    })()
    return () => {
      cancelled = true
      if (!handedOver) for (const b of loaded) b.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(
    () => () => {
      shownFrames.current?.forEach((b) => b.close())
      shownFrames.current = null
    },
    [],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !frames?.length) return
    const start = Math.min(trimStart, frames.length - 1)
    const end = trimEnd > start ? Math.min(trimEnd, frames.length) : frames.length
    const clip = frames.slice(start, end)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let last = -1
    const t0 = performance.now()
    const draw = (index: number): void => {
      const dpr = window.devicePixelRatio || 1
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      const f = clip[index] ?? clip[0]
      ctx.clearRect(0, 0, w, h)
      if (!f || f.width === 0) return // missing or already released
      const pad = 8 * dpr
      const k = Math.min((w - 2 * pad) / f.width, (h - 2 * pad) / (frameHeight ?? f.height))
      const dw = f.width * k
      const dh = f.height * k
      const x = (w - dw) / 2
      const y = h - pad - dh
      ctx.save()
      if (flip) {
        ctx.translate(x + dw, y)
        ctx.scale(-1, 1)
        ctx.drawImage(f, 0, 0, dw, dh)
      } else {
        ctx.drawImage(f, x, y, dw, dh)
      }
      ctx.restore()
      if (groundY !== undefined) {
        const gy = y + groundY * k
        ctx.strokeStyle = 'rgba(214, 92, 52, 0.85)'
        ctx.setLineDash([6 * dpr, 4 * dpr])
        ctx.lineWidth = 1.5 * dpr
        ctx.beginPath()
        ctx.moveTo(pad, gy)
        ctx.lineTo(w - pad, gy)
        ctx.stroke()
        ctx.setLineDash([])
      }
      setShown(index)
    }
    const tick = (now: number): void => {
      const i = frameAt((now - t0) * speed, fps, clip.length, loopMode)
      if (i !== last) {
        last = i
        draw(i)
      }
      if (playing) raf = requestAnimationFrame(tick)
    }
    draw(0)
    if (playing) raf = requestAnimationFrame(tick)
    const ro = new ResizeObserver(() => draw(Math.max(0, last)))
    ro.observe(canvas)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [frames, playing, fps, speed, loopMode, trimStart, trimEnd, flip, groundY, frameHeight])

  const total = frames ? (trimEnd > trimStart ? Math.min(trimEnd, frames.length) : frames.length) - Math.min(trimStart, frames.length - 1) : 0
  return (
    <div className={cx('relative overflow-hidden rounded-xl', backdropClass(backdrop), className)}>
      <canvas ref={canvasRef} role="img" aria-label={label} className="block size-full" data-testid="animation-player" data-frames={total} />
      {!frames && !error && <p className="absolute inset-0 grid place-items-center text-xs text-muted">Loading frames…</p>}
      {error && (
        <p role="alert" className="absolute inset-0 grid place-items-center p-3 text-center text-xs">
          {error}
        </p>
      )}
      {showControls && frames && (
        <div className="absolute bottom-2 left-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause' : 'Play'}
            className="grid size-8 place-items-center rounded-full bg-card/90 text-ink shadow hover:bg-card"
          >
            {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          </button>
          <span className="rounded-full bg-card/90 px-2 py-0.5 text-[11px] tabular-nums text-muted">
            {shown + 1} / {total}
          </span>
        </div>
      )}
    </div>
  )
}
