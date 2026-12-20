import { useState } from 'react'
import { AlertTriangle, Pencil, Star, Trash2 } from 'lucide-react'
import { BEHAVIOR_LABELS, type PoseInfo } from '@mypet/shared-types'
import { useJobFor } from '../hooks'
import { useApp } from '../state'
import { Badge, Button, ConfirmDialog, PetPreview, ProgressBar, cx } from '../ui'

const api = window.mypet

/** One photo of a pet: its cut-out, progress while it's being made, and quick actions. */
export function PoseCard({ pose, petName, onEdit, canDelete = true }: { pose: PoseInfo; petName: string; onEdit: () => void; canDelete?: boolean }) {
  const { guard } = useApp()
  const job = useJobFor(pose.id)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const active = job && (job.status === 'running' || job.status === 'queued')
  const pending = pose.status === 'pending'

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-card p-3" data-testid="pose-card" data-status={pose.status}>
      <div className="relative">
        <PetPreview url={pose.thumbUrl} name={petName} className={cx('h-36 p-1.5', (pending || active) && 'opacity-60')} />
        {pose.isMain && (
          <span className="absolute top-2 left-2">
            <Badge tone="accent">
              <Star size={12} aria-hidden="true" />
              Main photo
            </Badge>
          </span>
        )}
      </div>
      <div className="mt-2 min-h-5 truncate text-xs text-muted" title={pose.originalName ?? undefined}>
        {pose.label ? BEHAVIOR_LABELS[pose.label] : (pose.originalName ?? 'Photo')}
      </div>

      {(pending || active) && (
        <div className="mt-2 space-y-1" aria-live="polite">
          <ProgressBar value={job?.progress ?? 0} label={`Processing ${pose.originalName ?? 'photo'}`} />
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span>{job?.status === 'queued' ? 'Waiting for its turn…' : (job?.stage ?? 'Removing the background…')}</span>
            {job && (
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => void guard(() => api.cancelJob(job.id))}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {pose.status === 'failed' && !active && (
        <div role="alert" className="mt-2 rounded-lg bg-warn-soft p-2 text-xs">
          <p className="flex gap-1.5">
            <AlertTriangle size={14} className="mt-px shrink-0 text-warn" aria-hidden="true" />
            <span>{pose.error ?? 'Background removal failed.'}</span>
          </p>
          <Button className="mt-2 px-3 py-1 text-xs" onClick={() => void guard(() => api.retryPose(pose.id))}>
            Try again
          </Button>
        </div>
      )}

      <div className="mt-auto flex flex-wrap gap-1 pt-3">
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={onEdit} disabled={pending && !pose.sourceUrl}>
          <Pencil size={14} aria-hidden="true" />
          Edit
        </Button>
        {!pose.isMain && pose.status === 'ready' && (
          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => void guard(() => api.setMainPose(pose.petId, pose.id))}>
            <Star size={14} aria-hidden="true" />
            Make main
          </Button>
        )}
        {canDelete && (
          <Button variant="ghost" className="ml-auto px-2 py-1 text-xs" aria-label={`Delete photo ${pose.originalName ?? ''}`} onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        )}
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="Remove this photo?"
          body={
            <>
              <p>The cut-out and MyPet's copy of this photo are deleted.</p>
              <p className="text-muted">Your original photo on your computer is not touched.</p>
            </>
          }
          confirmLabel="Remove photo"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false)
            void guard(() => api.deletePose(pose.id))
          }}
        />
      )}
    </div>
  )
}
