import { useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import { MAX_ANIMATION_FRAMES, type AnimationImportKind } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Field, Modal, ProgressBar, Segmented, inputClass } from '../ui'
import { decodeVideoFrames } from './video-frames'

const api = window.mypet

type Kind = AnimationImportKind | 'webm'

const KINDS: { value: Kind; label: string; hint: string }[] = [
  { value: 'animated', label: 'Animated image', hint: 'An animated GIF, WebP or PNG (APNG).' },
  { value: 'spritesheet', label: 'Sprite sheet', hint: 'One PNG or WebP image with the frames in a grid.' },
  { value: 'frames', label: 'Frame images', hint: 'Several PNG, WebP or JPG images, one per frame, in name order.' },
  { value: 'webm', label: 'Transparent video', hint: 'A WebM video with a transparent background (VP8 or VP9 with alpha).' },
]

const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p

/** Import an animation the user already has. It is checked in the studio before it is used. */
export function ImportAnimationDialog({ petId, onClose }: { petId: string; onClose: () => void }) {
  const { guard, toast } = useApp()
  const [kind, setKind] = useState<Kind>('animated')
  const [paths, setPaths] = useState<string[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [name, setName] = useState('')
  const [ownTiming, setOwnTiming] = useState(true)
  const [fps, setFps] = useState(12)
  const [columns, setColumns] = useState(4)
  const [rows, setRows] = useState(1)
  const [frameCount, setFrameCount] = useState<number | ''>('')
  const [removeBackground, setRemoveBackground] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)

  const choose = async (): Promise<void> => {
    setProblem(null)
    if (kind === 'webm') {
      fileInput.current?.click()
      return
    }
    const picked = await api.pickFiles(kind === 'animated' ? 'animation' : kind)
    if (!picked.length) return
    if (kind === 'animated' && /\.webm$/i.test(picked[0] ?? '')) {
      setProblem('That is a video. Choose "Transparent video" for a WebM with a transparent background, or add normal videos in the Videos section.')
      return
    }
    if (kind === 'frames' && picked.length > MAX_ANIMATION_FRAMES) {
      setProblem(`Choose at most ${MAX_ANIMATION_FRAMES} frames.`)
      return
    }
    const sorted = kind === 'frames' ? [...picked].sort((a, b) => baseName(a).localeCompare(baseName(b), undefined, { numeric: true })) : picked
    setPaths(sorted)
    if (!name) setName(baseName(sorted[0] ?? '').replace(/\.[^.]+$/, '').replace(/[_-]?\d+$/, '').slice(0, 60) || 'Imported animation')
  }

  const chosen = kind === 'webm' ? !!file : kind === 'frames' ? paths.length >= 2 : paths.length === 1
  const invalid = !chosen ? 'Choose a file first.' : !name.trim() ? 'Give the animation a name.' : null

  const submit = async (): Promise<void> => {
    if (invalid) return
    setBusy(true)
    setProblem(null)
    try {
      if (kind === 'webm' && file) {
        abort.current = new AbortController()
        let decoded
        try {
          decoded = await decodeVideoFrames(file, fps, (done, total) => setProgress({ done, total }), abort.current.signal)
        } catch (err) {
          if ((err as Error).name !== 'AbortError') setProblem((err as Error).message)
          return
        }
        if (!decoded.hasAlpha) {
          setProblem("This video has no transparent background. Add it in the Videos section instead, and the app will remove the background for you.")
          return
        }
        const id = await guard(() => api.importAnimationFrames(petId, { name: name.trim(), fps, frames: decoded.frames, originName: file.name }))
        if (!id) return
      } else {
        const id = await guard(() =>
          api.importAnimation(petId, {
            kind: kind as AnimationImportKind,
            paths,
            name: name.trim(),
            fps: kind === 'animated' && ownTiming ? null : fps,
            ...(kind === 'spritesheet' ? { columns, rows, ...(frameCount ? { frameCount } : {}) } : {}),
            removeBackground,
          }),
        )
        if (!id) return
      }
      toast('info', `Importing "${name.trim()}". Check it in the studio when it's ready.`)
      onClose()
    } finally {
      setBusy(false)
      setProgress(null)
      abort.current = null
    }
  }

  return (
    <Modal title="Import an animation" onClose={onClose} busy={busy}>
      <div className="space-y-4">
        <Segmented
          label="What kind of file"
          size="sm"
          value={kind}
          onChange={(k) => {
            setKind(k)
            setPaths([])
            setFile(null)
            setProblem(null)
          }}
          options={KINDS.map((k) => ({ value: k.value, label: k.label, hint: k.hint }))}
        />
        <p className="text-xs text-muted">{KINDS.find((k) => k.value === kind)?.hint} Only import animations of your own pet that you have the right to use.</p>

        <div className="flex items-center gap-3">
          <Button onClick={() => void choose()} disabled={busy}>
            <FileUp size={16} aria-hidden="true" />
            {kind === 'frames' ? 'Choose frames…' : 'Choose file…'}
          </Button>
          <span className="min-w-0 truncate text-sm text-muted" data-testid="import-chosen">
            {kind === 'webm' ? (file?.name ?? 'Nothing chosen') : paths.length > 1 ? `${paths.length} images` : paths[0] ? baseName(paths[0]) : 'Nothing chosen'}
          </span>
          <input
            ref={fileInput}
            type="file"
            accept="video/webm,.webm"
            className="hidden"
            data-testid="webm-input"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null
              setFile(f)
              if (f && !name) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 60))
              e.target.value = ''
            }}
          />
        </div>

        <Field label="Name" htmlFor="import-name">
          <input id="import-name" className={inputClass} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tail wag" />
        </Field>

        {kind === 'animated' && (
          <label className="flex gap-2.5 text-sm">
            <input type="checkbox" checked={ownTiming} onChange={(e) => setOwnTiming(e.target.checked)} />
            Use the file's own timing
          </label>
        )}
        {!(kind === 'animated' && ownTiming) && (
          <Field label={`Frames per second: ${fps}`} htmlFor="import-fps">
            <input id="import-fps" type="range" min={2} max={30} step={1} value={fps} onChange={(e) => setFps(Number(e.target.value))} className="w-full" />
          </Field>
        )}

        {kind === 'spritesheet' && (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Columns" htmlFor="sheet-cols">
              <input id="sheet-cols" type="number" min={1} max={64} className={inputClass} value={columns} onChange={(e) => setColumns(Math.max(1, Math.min(64, Number(e.target.value) || 1)))} />
            </Field>
            <Field label="Rows" htmlFor="sheet-rows">
              <input id="sheet-rows" type="number" min={1} max={64} className={inputClass} value={rows} onChange={(e) => setRows(Math.max(1, Math.min(64, Number(e.target.value) || 1)))} />
            </Field>
            <Field label="Frames" htmlFor="sheet-count" hint="Blank = all">
              <input
                id="sheet-count"
                type="number"
                min={1}
                max={columns * rows}
                className={inputClass}
                value={frameCount}
                onChange={(e) => setFrameCount(e.target.value === '' ? '' : Math.max(1, Math.min(columns * rows, Number(e.target.value) || 1)))}
              />
            </Field>
          </div>
        )}

        {kind !== 'webm' && (
          <label className="flex gap-2.5">
            <input type="checkbox" className="mt-1" checked={removeBackground} onChange={(e) => setRemoveBackground(e.target.checked)} />
            <span>
              <span className="text-sm font-medium">Remove the background</span>
              <span className="block text-xs text-muted">For frames that aren't transparent already. Frames without any transparency always have it removed.</span>
            </span>
          </label>
        )}

        {progress && <ProgressBar value={progress.done / progress.total} label={`Reading frame ${progress.done} of ${progress.total}`} />}
        {progress && (
          <p className="text-xs text-muted" aria-live="polite">
            Reading frame {progress.done} of {progress.total}…
          </p>
        )}
        {problem && (
          <p role="alert" className="rounded-xl bg-warn-soft p-3 text-sm">
            {problem}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button
            onClick={() => {
              if (abort.current) abort.current.abort()
              else onClose()
            }}
          >
            Cancel
          </Button>
          <Button variant="primary" disabled={!!invalid || busy} onClick={() => void submit()}>
            {busy ? 'Importing…' : 'Import'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
