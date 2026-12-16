import { useState } from 'react'
import { Clapperboard, Film, Trash2 } from 'lucide-react'
import type { MediaInfo } from '@mypet/shared-types'
import { useJobFor } from '../hooks'
import { useApp } from '../state'
import { Button, ConfirmDialog, ProgressBar } from '../ui'

const api = window.mypet

const mb = (b: number): string => (b >= 1024 * 1024 * 1024 ? `${(b / 1024 / 1024 / 1024).toFixed(1)} GB` : `${Math.max(0.1, b / 1024 / 1024).toFixed(1)} MB`)

/** One of the pet's videos: preview images, details, and "make an animation". */
export function VideoCard({ media, onMake }: { media: MediaInfo; onMake: () => void }) {
  const { guard } = useApp()
  const job = useJobFor(media.id)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const working = job && (job.status === 'running' || job.status === 'queued')
  const seconds = (media.durationMs ?? 0) / 1000

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-card p-3" data-testid="video-card" data-thumbs={media.thumbsStatus ?? ''}>
      <div className="flex h-24 gap-0.5 overflow-hidden rounded-xl bg-[#26221f]">
        {media.thumbs.length ? (
          media.thumbs.slice(0, 4).map((t) => <img key={t.url} src={t.url} alt="" className="h-full min-w-0 flex-1 object-cover" draggable={false} />)
        ) : (
          <div className="grid w-full place-items-center text-white/70">
            <Film size={24} aria-hidden="true" />
          </div>
        )}
      </div>
      <p className="mt-2 truncate text-sm font-medium" title={media.originalName}>
        {media.originalName}
      </p>
      <p className="text-xs text-muted">
        {seconds.toFixed(1)} s{media.width && media.height ? ` · ${media.width}×${media.height}` : ''}
        {media.fps ? ` · ${Math.round(media.fps)} fps` : ''} · {mb(media.bytes)}
      </p>
      {media.usedBy > 0 && (
        <p className="text-xs text-muted">
          {media.usedBy} animation{media.usedBy === 1 ? '' : 's'} made from it
        </p>
      )}
      {working && (
        <div className="mt-2 space-y-1" aria-live="polite">
          <ProgressBar value={job.progress} label={job.title} />
          <p className="text-xs text-muted">{job.stage}</p>
        </div>
      )}
      {media.thumbsStatus === 'failed' && !working && (
        <p className="mt-2 rounded-lg bg-warn-soft p-2 text-xs">Preview images couldn't be made. You can still make animations from this video.</p>
      )}
      <div className="mt-auto flex gap-1 pt-3">
        <Button variant="primary" className="flex-1 px-3 py-1.5 text-xs" onClick={onMake} disabled={!media.playable && media.thumbsStatus === 'pending'}>
          <Clapperboard size={14} aria-hidden="true" />
          {!media.playable && media.thumbsStatus === 'pending' ? 'Making previews…' : 'Make an animation'}
        </Button>
        <Button variant="ghost" className="px-2.5 py-1.5 text-xs" aria-label={`Delete ${media.originalName}`} onClick={() => setConfirmDelete(true)}>
          <Trash2 size={14} aria-hidden="true" />
        </Button>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title={`Remove "${media.originalName}"?`}
          body={
            <>
              <p>MyPet's copy of this video is removed. Animations already made from it are kept, but can't be made again.</p>
              <p className="text-muted">Your original video on your computer is not touched.</p>
            </>
          }
          confirmLabel="Remove video"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false)
            void guard(() => api.deleteMedia(media.id))
          }}
        />
      )}
    </div>
  )
}
