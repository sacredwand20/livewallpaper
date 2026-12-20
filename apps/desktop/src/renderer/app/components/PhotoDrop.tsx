import { useState, type DragEvent } from 'react'
import { ImagePlus } from 'lucide-react'
import { useApp } from '../state'
import { Button, cx } from '../ui'

const api = window.mypet

/** Drop photos here or browse. Files are copied into the app; the originals are never changed. */
export function PhotoDrop({ petId, compact, onAdded }: { petId: string; compact?: boolean; onAdded?: (count: number) => void }) {
  const { toast, guard } = useApp()
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])

  const add = async (paths: string[]): Promise<void> => {
    if (!paths.length) return
    setBusy(true)
    const res = await guard(() => api.addPhotos(petId, paths))
    setBusy(false)
    if (!res) return
    setProblems(res.problems)
    if (res.added) {
      toast('info', res.added === 1 ? 'Photo added. Removing the background…' : `${res.added} photos added. Removing the backgrounds…`)
      onAdded?.(res.added)
    }
  }
  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setOver(false)
    const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean)
    void add(paths)
  }
  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cx(
          'flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed text-center transition-colors',
          compact ? 'p-4' : 'p-8',
          over ? 'border-accent bg-soft' : 'border-line',
        )}
      >
        <ImagePlus size={compact ? 22 : 30} className="text-muted" aria-hidden="true" />
        <p className="text-sm font-medium">{busy ? 'Adding…' : 'Drop photos of your pet here'}</p>
        {!compact && <p className="max-w-sm text-xs text-muted">JPG, PNG, WebP or HEIC. One clear photo is enough; more photos (sitting, lying, sleeping) let your pet change poses.</p>}
        <Button disabled={busy} onClick={() => void api.pickFiles('photos').then(add)}>
          Browse…
        </Button>
      </div>
      {problems.length > 0 && (
        <ul role="alert" className="mt-3 space-y-1 rounded-xl bg-warn-soft p-3 text-sm">
          {problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
