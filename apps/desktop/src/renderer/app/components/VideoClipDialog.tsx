import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Crosshair, Pause, Play } from 'lucide-react'
import {
  MAX_ANIMATION_FRAMES,
  MAX_CLIP_SECONDS,
  MIN_CLIP_SECONDS,
  type MediaInfo,
  type VideoAnimationRequest,
} from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Field, Modal, Segmented, cx, inputClass } from '../ui'

const api = window.mypet

const FPS_CHOICES = ['8', '12', '15', '24'] as const
const NAME_IDEAS = ['Walking', 'Sitting', 'Lying down', 'Sleeping', 'Playing', 'Grooming', 'Looking around', 'Stretching']

const round1 = (v: number): number => Math.round(v * 10) / 10
const fmt = (s: number): string => `${s.toFixed(1)} s`

/** Where a click lands on media shown with object-fit: contain, as 0..1 of the picture (null if outside it). */
export function pointInContained(
  click: { x: number; y: number },
  box: { width: number; height: number },
  media: { width: number; height: number },
): { x: number; y: number } | null {
  if (box.width <= 0 || box.height <= 0 || media.width <= 0 || media.height <= 0) return null
  const k = Math.min(box.width / media.width, box.height / media.height)
  const w = media.width * k
  const h = media.height * k
  const x = (click.x - (box.width - w) / 2) / w
  const y = (click.y - (box.height - h) / 2) / h
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null
}

/**
 * Choose part of a video and how to turn it into an animation. The video plays here when the
 * built-in player supports its format; otherwise the worker-made preview images are shown.
 */
export function VideoClipDialog({
  petId,
  media,
  initial,
  onClose,
}: {
  petId: string
  media: MediaInfo
  initial?: VideoAnimationRequest | null
  onClose: () => void
}) {
  const { guard, toast } = useApp()
  const duration = Math.max(0.1, (media.durationMs ?? 0) / 1000)
  const [start, setStart] = useState(() => initial?.start ?? 0)
  const [end, setEnd] = useState(() => initial?.end ?? round1(Math.min(duration, 3)))
  const [fps, setFps] = useState<string>(() => String(initial?.fps ?? 12))
  const [name, setName] = useState(initial?.name ?? '')
  const [subject, setSubject] = useState(initial?.subject ?? null)
  const [picking, setPicking] = useState(false)
  const [stabilize, setStabilize] = useState(initial?.stabilize ?? true)
  const [lockGround, setLockGround] = useState(initial?.lockGround ?? true)
  const [autoLoop, setAutoLoop] = useState(initial?.autoLoop ?? true)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(initial?.start ?? 0)
  const [videoFailed, setVideoFailed] = useState(!media.playable || !media.url)
  const [playing, setPlaying] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)

  const length = end - start
  const fpsNum = Number(fps)
  const frames = Math.round(length * fpsNum)
  const problem =
    !(start >= 0 && end <= duration + 0.05)
      ? 'The selected part must be inside the video.'
      : length < MIN_CLIP_SECONDS
        ? `Choose a part at least ${MIN_CLIP_SECONDS} seconds long.`
        : length > MAX_CLIP_SECONDS
          ? `Choose a part no longer than ${MAX_CLIP_SECONDS} seconds.`
          : frames > MAX_ANIMATION_FRAMES
            ? `That is ${frames} frames; the most is ${MAX_ANIMATION_FRAMES}. Choose a shorter part or fewer frames per second.`
            : frames < 2
              ? 'That is too few frames. Choose a longer part.'
              : !name.trim()
                ? 'Give the animation a name.'
                : null

  // Keep the video inside the selection while it plays.
  useEffect(() => {
    const v = videoRef.current
    if (!v || videoFailed) return
    const onTime = (): void => {
      setNow(v.currentTime)
      if (playing && v.currentTime >= end) v.currentTime = start
    }
    v.addEventListener('timeupdate', onTime)
    return () => v.removeEventListener('timeupdate', onTime)
  }, [playing, start, end, videoFailed])

  const seek = (t: number): void => {
    const clamped = Math.min(duration, Math.max(0, t))
    setNow(clamped)
    const v = videoRef.current
    if (v && !videoFailed) v.currentTime = clamped
  }

  const togglePlay = (): void => {
    const v = videoRef.current
    if (!v || videoFailed) return
    if (playing) {
      v.pause()
      setPlaying(false)
    } else {
      if (v.currentTime < start || v.currentTime >= end) v.currentTime = start
      void v.play().then(
        () => setPlaying(true),
        () => setVideoFailed(true),
      )
    }
  }

  const nearestThumb = useMemo(() => {
    let best = media.thumbs[0]
    for (const t of media.thumbs) if (best && Math.abs(t.time - now) < Math.abs(best.time - now)) best = t
    return best
  }, [media.thumbs, now])

  const pick = (e: MouseEvent<HTMLElement>): void => {
    if (!picking) return
    const box = e.currentTarget.getBoundingClientRect()
    const p = pointInContained(
      { x: e.clientX - box.left, y: e.clientY - box.top },
      box,
      { width: media.width ?? box.width, height: media.height ?? box.height },
    )
    if (!p) return
    setSubject({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 })
    setPicking(false)
  }

  const submit = async (): Promise<void> => {
    if (problem) return
    setBusy(true)
    const req: VideoAnimationRequest = {
      mediaId: media.id,
      name: name.trim(),
      start: round1(start),
      end: round1(end),
      fps: fpsNum,
      subject,
      stabilize,
      lockGround,
      autoLoop,
    }
    const id = await guard(() => api.createVideoAnimation(petId, req))
    setBusy(false)
    if (!id) return
    toast('info', `Making "${req.name}". The background is removed from each frame on this computer, so this can take a while.`)
    onClose()
  }

  const pct = (t: number): string => `${(t / duration) * 100}%`

  return (
    <Modal title={`Make an animation from "${media.originalName}"`} onClose={onClose} wide busy={busy}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-3">
          <div
            className={cx('relative aspect-video overflow-hidden rounded-xl bg-[#26221f]', picking && 'cursor-crosshair')}
            onClick={pick}
            data-testid="clip-preview"
          >
            {!videoFailed && media.url ? (
              <video
                ref={videoRef}
                src={media.url}
                muted
                playsInline
                preload="metadata"
                className="size-full object-contain"
                onError={() => setVideoFailed(true)}
                onLoadedMetadata={(e) => (e.currentTarget.currentTime = now)}
                aria-label={`Video ${media.originalName}`}
              />
            ) : nearestThumb ? (
              <img src={nearestThumb.url} alt={`Preview at ${fmt(nearestThumb.time)}`} className="size-full object-contain" draggable={false} />
            ) : (
              <p className="grid size-full place-items-center p-4 text-center text-sm text-white/80">
                {media.thumbsStatus === 'pending' ? 'Making previews…' : 'No preview available.'}
              </p>
            )}
            {subject && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent/70 shadow"
                style={markerStyle(subject, media)}
              />
            )}
            {picking && (
              <p className="pointer-events-none absolute inset-x-0 top-2 mx-auto w-fit rounded-full bg-card px-3 py-1 text-xs font-medium shadow">
                Click your pet in the picture
              </p>
            )}
          </div>

          {videoFailed && (
            <p className="text-xs text-muted">
              This video can't be played inside the app, so still previews are shown instead. The animation is still made from the full video.
            </p>
          )}

          <div className="flex items-center gap-3">
            <Button className="px-3" disabled={videoFailed} onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play the selected part'}>
              {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </Button>
            <input
              type="range"
              aria-label="Position in the video"
              className="flex-1"
              min={0}
              max={duration}
              step={0.05}
              value={now}
              onChange={(e) => seek(Number(e.target.value))}
            />
            <span className="w-24 text-right text-sm tabular-nums text-muted">
              {fmt(now)} / {fmt(duration)}
            </span>
          </div>

          {media.thumbs.length > 0 && (
            <div className="relative">
              <div className="flex gap-1 overflow-hidden rounded-lg">
                {media.thumbs.map((t) => (
                  <button
                    key={t.url}
                    type="button"
                    onClick={() => seek(t.time)}
                    className="min-w-0 flex-1"
                    aria-label={`Go to ${fmt(t.time)}`}
                  >
                    <img src={t.url} alt="" className="h-12 w-full object-cover" draggable={false} />
                  </button>
                ))}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 rounded-md border-2 border-accent bg-accent/15"
                style={{ left: pct(start), width: pct(Math.max(0, end - start)) }}
              />
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-[-3px] w-0.5 bg-white shadow" style={{ left: pct(now) }} />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Start" htmlFor="clip-start">
              <div className="flex gap-2">
                <input
                  id="clip-start"
                  type="number"
                  className={inputClass}
                  min={0}
                  max={duration}
                  step={0.1}
                  value={round1(start)}
                  onChange={(e) => setStart(Math.max(0, Number(e.target.value)))}
                />
                <Button className="shrink-0 px-3 text-xs" onClick={() => setStart(round1(now))}>
                  Start here
                </Button>
              </div>
            </Field>
            <Field label="End" htmlFor="clip-end">
              <div className="flex gap-2">
                <input
                  id="clip-end"
                  type="number"
                  className={inputClass}
                  min={0}
                  max={duration}
                  step={0.1}
                  value={round1(end)}
                  onChange={(e) => setEnd(Math.min(duration, Number(e.target.value)))}
                />
                <Button className="shrink-0 px-3 text-xs" onClick={() => setEnd(round1(now))}>
                  End here
                </Button>
              </div>
            </Field>
          </div>
          <p className="text-xs text-muted">
            Pick a part where your pet does one thing (walking, sitting down, sleeping…) and stays fully in view. Up to {MAX_CLIP_SECONDS} seconds.
          </p>
        </div>

        <div className="space-y-4">
          <Field label="Name" htmlFor="clip-name">
            <input id="clip-name" className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Walking" />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {NAME_IDEAS.map((n) => (
              <button key={n} type="button" onClick={() => setName(n)} className="rounded-full border border-line px-2.5 py-0.5 text-xs hover:bg-soft">
                {n}
              </button>
            ))}
          </div>

          <div>
            <p className="mb-1.5 text-sm font-medium">Smoothness</p>
            <Segmented
              label="Frames per second"
              value={fps}
              onChange={setFps}
              options={FPS_CHOICES.map((f) => ({ value: f, label: `${f} fps` }))}
            />
            <p className="mt-1.5 text-xs text-muted">
              {fmt(Math.max(0, length))} at {fps} frames per second = <span className="font-medium text-ink">{Math.max(0, frames)} frames</span>. More frames look smoother but take longer to make.
            </p>
          </div>

          <div className="space-y-2">
            <Check label="Keep it steady" hint="Removes camera shake and keeps your pet the same size." checked={stabilize} onChange={setStabilize} />
            <Check label="Keep the feet on the ground" hint="Lines up the paws so your pet doesn't float." checked={lockGround} onChange={setLockGround} />
            <Check label="Make it loop smoothly" hint="Ends the animation where it matches the start." checked={autoLoop} onChange={setAutoLoop} />
          </div>

          <div className="rounded-xl bg-soft p-3 text-xs">
            <p className="font-medium text-ink">More than one animal in the video?</p>
            <p className="mt-0.5 text-muted">Click your pet at the start of the selected part so the right one is kept.</p>
            <div className="mt-2 flex gap-2">
              <Button
                className="px-3 py-1.5 text-xs"
                onClick={() => {
                  seek(start)
                  setPicking((p) => !p)
                }}
                aria-pressed={picking}
              >
                <Crosshair size={14} aria-hidden="true" />
                {picking ? 'Cancel' : subject ? 'Pick again' : 'Pick my pet'}
              </Button>
              {subject && (
                <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setSubject(null)}>
                  Clear
                </Button>
              )}
            </div>
          </div>

          {problem && (
            <p role="status" className="rounded-xl bg-warn-soft p-3 text-xs">
              {problem}
            </p>
          )}
          <p className="text-xs text-muted">
            Everything is done on this computer. The new animation appears in the studio for you to check before your pet uses it.
          </p>
          <div className="flex justify-end gap-2">
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!!problem || busy} onClick={() => void submit()}>
              {busy ? 'Starting…' : 'Make animation'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function markerStyle(p: { x: number; y: number }, media: MediaInfo): { left: string; top: string } {
  // The marker sits on the picture inside a 16:9 box (object-fit: contain).
  const box = { width: 16, height: 9 }
  const w = media.width ?? 16
  const h = media.height ?? 9
  const k = Math.min(box.width / w, box.height / h)
  const fw = (w * k) / box.width
  const fh = (h * k) / box.height
  return { left: `${((1 - fw) / 2 + p.x * fw) * 100}%`, top: `${((1 - fh) / 2 + p.y * fh) * 100}%` }
}

function Check({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer gap-2.5">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  )
}
