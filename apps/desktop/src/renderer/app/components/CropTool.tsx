import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { CropRect, PoseInfo } from '@mypet/shared-types'
import { Button } from '../ui'

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'
const MIN = 0.05

function clampRect(r: CropRect): CropRect {
  const width = Math.min(1, Math.max(MIN, r.width))
  const height = Math.min(1, Math.max(MIN, r.height))
  return { x: Math.min(1 - width, Math.max(0, r.x)), y: Math.min(1 - height, Math.max(0, r.y)), width, height }
}

/** Resize one corner, keeping the opposite corner where it is. */
function dragCorner(start: CropRect, h: Exclude<Handle, 'move'>, dx: number, dy: number): CropRect {
  let x1 = start.x
  let y1 = start.y
  let x2 = start.x + start.width
  let y2 = start.y + start.height
  if (h === 'nw' || h === 'sw') x1 = Math.min(x2 - MIN, Math.max(0, x1 + dx))
  else x2 = Math.max(x1 + MIN, Math.min(1, x2 + dx))
  if (h === 'nw' || h === 'ne') y1 = Math.min(y2 - MIN, Math.max(0, y1 + dy))
  else y2 = Math.max(y1 + MIN, Math.min(1, y2 + dy))
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
}

/**
 * Choose the part of the photo with your pet in it (useful when it is small in a big photo, or
 * another animal is nearby). Applying it removes the background again from that part only.
 */
export function CropTool({ pose, onApply, onCancel }: { pose: PoseInfo; onApply: (crop: CropRect | null) => Promise<void>; onCancel: () => void }) {
  const url = pose.originalUrl ?? (pose.crop ? null : pose.sourceUrl)
  const box = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState<CropRect>(pose.crop ?? { x: 0.05, y: 0.05, width: 0.9, height: 0.9 })
  const [busy, setBusy] = useState(false)
  const drag = useRef<{ h: Handle; px: number; py: number; start: CropRect } | null>(null)
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => setRect(pose.crop ?? { x: 0.05, y: 0.05, width: 0.9, height: 0.9 }), [pose.crop])

  if (!url) {
    return (
      <div className="space-y-4 text-sm">
        <p>This photo's format can't be shown for cropping. You can still touch up the background by hand.</p>
        <div className="flex justify-end">
          <Button onClick={onCancel}>Back</Button>
        </div>
      </div>
    )
  }

  const onDown = (h: Handle) => (e: PointerEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { h, px: e.clientX, py: e.clientY, start: rect }
  }
  const onMove = (e: PointerEvent): void => {
    const d = drag.current
    const el = box.current
    if (!d || !el) return
    const dx = (e.clientX - d.px) / el.clientWidth
    const dy = (e.clientY - d.py) / el.clientHeight
    setRect(d.h === 'move' ? clampRect({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }) : dragCorner(d.start, d.h, dx, dy))
  }
  const onUp = (): void => {
    drag.current = null
  }
  const onKey = (e: KeyboardEvent): void => {
    const step = e.shiftKey ? 0.05 : 0.01
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const m = moves[e.key]
    if (!m) return
    e.preventDefault()
    setRect((r) => (e.altKey ? clampRect({ ...r, width: r.width + m[0], height: r.height + m[1] }) : clampRect({ ...r, x: r.x + m[0], y: r.y + m[1] })))
  }
  const apply = async (crop: CropRect | null): Promise<void> => {
    setBusy(true)
    try {
      await onApply(crop)
    } finally {
      setBusy(false)
    }
  }
  const pct = (v: number): string => `${v * 100}%`
  const corner = (h: Exclude<Handle, 'move'>, cls: string) => (
    <span
      onPointerDown={onDown(h)}
      className={`absolute size-4 rounded-sm border-2 border-white bg-accent shadow ${cls}`}
      style={{ touchAction: 'none' }}
      aria-hidden="true"
    />
  )

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Drag the box around your pet. Leave a little space around ears and tail. Arrow keys move it; Alt + arrows resize it.</p>
      <div className="flex justify-center">
        <div ref={box} className="relative inline-block max-w-full select-none" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <img
            src={url}
            alt="Your original photo"
            draggable={false}
            onLoad={(e) => setImgSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="block max-h-[58vh] max-w-full"
          />
          {imgSize && (
            <>
              {/* Dim everything outside the crop */}
              <div className="pointer-events-none absolute inset-0 bg-black/45" style={{ clipPath: `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${pct(rect.x)} ${pct(rect.y)},${pct(rect.x)} ${pct(rect.y + rect.height)},${pct(rect.x + rect.width)} ${pct(rect.y + rect.height)},${pct(rect.x + rect.width)} ${pct(rect.y)},${pct(rect.x)} ${pct(rect.y)})` }} />
              <div
                role="slider"
                tabIndex={0}
                aria-label="Crop area"
                aria-valuetext={`${Math.round(rect.width * 100)}% wide, ${Math.round(rect.height * 100)}% tall`}
                onKeyDown={onKey}
                onPointerDown={onDown('move')}
                className="absolute cursor-move border-2 border-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
                style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.width), height: pct(rect.height), touchAction: 'none' }}
              >
                {corner('nw', '-top-2 -left-2 cursor-nwse-resize')}
                {corner('ne', '-top-2 -right-2 cursor-nesw-resize')}
                {corner('sw', '-bottom-2 -left-2 cursor-nesw-resize')}
                {corner('se', '-right-2 -bottom-2 cursor-nwse-resize')}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" disabled={busy || !pose.crop} onClick={() => void apply(null)}>
          Use the whole photo
        </Button>
        <div className="flex gap-2">
          <Button onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void apply(rect)}>
            {busy ? 'Starting…' : 'Crop and remove background again'}
          </Button>
        </div>
      </div>
      <p className="text-xs text-muted">Cropping replaces any touch-ups you made by hand on this photo.</p>
    </div>
  )
}
