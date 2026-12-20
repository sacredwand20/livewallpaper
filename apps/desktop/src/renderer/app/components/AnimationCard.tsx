import { useState } from 'react'
import { AlertTriangle, CircleCheck, Pencil, Trash2 } from 'lucide-react'
import { BEHAVIOR_LABELS, type AnimationInfo, type Behavior } from '@mypet/shared-types'
import { useJobFor } from '../hooks'
import { useApp } from '../state'
import { Badge, Button, ConfirmDialog, ProgressBar, cx } from '../ui'
import { AnimationPlayer } from './AnimationPlayer'

const api = window.mypet

export const SOURCE_LABELS: Record<AnimationInfo['source'], string> = {
  video: 'From your video',
  import: 'Imported',
  generated: 'AI-generated',
}

/** One animation in the studio: a live preview, its state, and quick actions. */
export function AnimationCard({ anim, usedFor, onEdit }: { anim: AnimationInfo; usedFor: Behavior[]; onEdit: () => void }) {
  const { guard } = useApp()
  const job = useJobFor(anim.id)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const active = job && (job.status === 'running' || job.status === 'queued')
  const pending = anim.status === 'pending' || active
  const ready = anim.status === 'ready' && !active

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-card p-3" data-testid="animation-card" data-status={anim.status} data-approved={anim.approved}>
      {ready ? (
        <AnimationPlayer
          urls={anim.frameUrls}
          fps={anim.fps}
          speed={anim.speed}
          loopMode={anim.loopMode}
          trimStart={anim.trimStart}
          trimEnd={anim.trimEnd}
          className="h-40"
          label={`${anim.name} animation`}
          showControls={false}
        />
      ) : (
        <div className="checker grid h-40 place-items-center rounded-xl text-xs text-muted">{pending ? 'Working on it…' : 'No frames'}</div>
      )}
      <div className="mt-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium" title={anim.name}>
            {anim.name}
          </p>
          <p className="truncate text-xs text-muted" title={anim.origin ?? undefined}>
            {SOURCE_LABELS[anim.source]}
            {anim.origin ? ` · ${anim.origin}` : ''}
          </p>
        </div>
        {ready &&
          (anim.approved ? (
            <Badge tone="ok" title="Approved for use on the desktop">
              <CircleCheck size={12} aria-hidden="true" />
              Approved
            </Badge>
          ) : (
            <Badge tone="warn">Check me</Badge>
          ))}
      </div>
      {ready && (
        <p className="mt-1 text-xs text-muted">
          {anim.frameCount} frames · {anim.fps} fps
          {usedFor.length > 0 && ` · Used for ${usedFor.map((b) => BEHAVIOR_LABELS[b].toLowerCase()).join(', ')}`}
        </p>
      )}

      {pending && (
        <div className="mt-2 space-y-1" aria-live="polite">
          <ProgressBar value={job?.progress ?? 0} label={`Processing ${anim.name}`} />
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span className="truncate">{job?.status === 'queued' ? 'Waiting for its turn…' : (job?.stage ?? 'Starting…')}</span>
            {job && (
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => void guard(() => api.cancelJob(job.id))}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {anim.status === 'failed' && !active && (
        <div role="alert" className="mt-2 rounded-lg bg-warn-soft p-2 text-xs">
          <p className="flex gap-1.5">
            <AlertTriangle size={14} className="mt-px shrink-0 text-warn" aria-hidden="true" />
            <span>{anim.error ?? 'Making this animation failed.'}</span>
          </p>
          <Button className="mt-2 px-3 py-1 text-xs" onClick={() => void guard(() => api.retryAnimation(anim.id))}>
            Try again
          </Button>
        </div>
      )}

      <div className={cx('mt-auto flex gap-1 pt-3')}>
        {ready && (
          <Button variant={anim.approved ? 'secondary' : 'primary'} className="flex-1 px-3 py-1.5 text-xs" onClick={onEdit}>
            <Pencil size={14} aria-hidden="true" />
            {anim.approved ? 'Edit' : 'Check and approve'}
          </Button>
        )}
        <Button variant="ghost" className="px-2.5 py-1.5 text-xs" aria-label={`Delete ${anim.name}`} onClick={() => setConfirmDelete(true)}>
          <Trash2 size={14} aria-hidden="true" />
        </Button>
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title={`Delete "${anim.name}"?`}
          body={
            <>
              <p>The animation's frames are removed from MyPet{usedFor.length ? ', and your pet stops using it' : ''}.</p>
              <p className="text-muted">
                {anim.source === 'video' ? 'The video it was made from is kept, so you can make it again.' : 'Your original file on your computer is not touched.'}
              </p>
            </>
          }
          confirmLabel="Delete animation"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false)
            void guard(() => api.deleteAnimation(anim.id))
          }}
        />
      )}
    </div>
  )
}
