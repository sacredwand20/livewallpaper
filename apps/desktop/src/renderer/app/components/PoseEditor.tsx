import { useEffect, useState } from 'react'
import { BEHAVIORS, BEHAVIOR_LABELS, FACINGS, type Behavior, type Facing, type PoseInfo } from '@mypet/shared-types'
import { useJobFor } from '../hooks'
import { useApp } from '../state'
import { BACKDROPS, Button, ConfirmDialog, Modal, PetPreview, ProgressBar, Segmented, backdropClass, cx, type Backdrop } from '../ui'
import { BackgroundEditor } from './BackgroundEditor'
import { CropTool } from './CropTool'

const api = window.mypet

type Tab = 'edges' | 'brush' | 'crop'

export const FACING_LABELS: Record<Facing, string> = { left: 'Left', right: 'Right', front: 'Towards you' }

/** Range input that reports its value only when the user lets go (each change re-runs a job). */
function CommitRange({
  label,
  value,
  min,
  max,
  step,
  left,
  right,
  disabled,
  onCommit,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  left: string
  right: string
  disabled?: boolean
  onCommit: (v: number) => void
}) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = (): void => {
    if (v !== value) onCommit(v)
  }
  return (
    <label className={cx('block', disabled && 'opacity-60')}>
      <span className="text-sm font-medium">{label}</span>
      <input
        type="range"
        className="mt-2 w-full"
        min={min}
        max={max}
        step={step}
        value={v}
        disabled={disabled}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="flex justify-between text-xs text-muted">
        <span>{left}</span>
        <span>{right}</span>
      </span>
    </label>
  )
}

/** Pick which animal(s) to keep when a photo has more than one. */
function AnimalPicker({ pose, disabled, onChange }: { pose: PoseInfo; disabled: boolean; onChange: (keep: number[] | null) => void }) {
  if (pose.components.length < 2 || !pose.sourceUrl) return null
  const keep = pose.keep
  const isKept = (id: number): boolean => keep === null || keep.includes(id)
  const toggle = (id: number): void => {
    const cur = keep ?? pose.components.map((c) => c.id)
    const next = cur.includes(id) ? cur.filter((k) => k !== id) : [...cur, id].sort()
    if (!next.length) return
    onChange(next.length === pose.components.length ? null : next)
  }
  const W = pose.sourceWidth
  const H = pose.sourceHeight
  return (
    <div>
      <p className="text-sm font-medium">More than one animal found</p>
      <p className="mb-2 text-xs text-muted">Click an animal to keep or remove it.</p>
      <div className="relative inline-block max-w-full">
        <img src={pose.sourceUrl} alt="Your photo" className="block max-h-56 max-w-full rounded-lg" draggable={false} />
        {pose.components.map((c, i) => (
          <button
            key={c.id}
            type="button"
            disabled={disabled}
            aria-pressed={isKept(c.id)}
            aria-label={`Animal ${i + 1}${isKept(c.id) ? ', kept' : ', removed'}`}
            onClick={() => toggle(c.id)}
            className={cx(
              'absolute rounded-md border-2 text-xs font-semibold',
              isKept(c.id) ? 'border-accent bg-accent/15 text-accent-ink' : 'border-dashed border-white bg-black/40 text-white',
            )}
            style={{ left: `${(c.x / W) * 100}%`, top: `${(c.y / H) * 100}%`, width: `${(c.width / W) * 100}%`, height: `${(c.height / H) * 100}%` }}
          >
            <span className={cx('absolute top-1 left-1 rounded px-1.5', isKept(c.id) ? 'bg-accent' : 'bg-black/60')}>{isKept(c.id) ? `Keep ${i + 1}` : 'Removed'}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Everything you can do to one photo: fine-tune the edge, touch up by hand, crop, say what the
 * pet is doing in it. Each change re-makes the cut-out on this computer.
 */
export function PoseEditor({ pose, petName, onClose }: { pose: PoseInfo; petName: string; onClose: () => void }) {
  const { guard, toast } = useApp()
  const job = useJobFor(pose.id)
  const working = pose.status === 'pending' || job?.status === 'running' || job?.status === 'queued'
  const [tab, setTab] = useState<Tab>('edges')
  const [backdrop, setBackdrop] = useState<Backdrop>('checker')
  const [confirmReset, setConfirmReset] = useState(false)

  const edit = (e: { softness?: number; edgeShift?: number; keep?: number[] | null }): void => {
    void guard(() => api.editPose(pose.id, e))
  }
  const meta = (m: { label?: Behavior | null; facing?: Facing }): void => {
    void guard(() => api.updatePose(pose.id, m))
  }
  const replace = async (): Promise<void> => {
    const [path] = await api.pickFiles('photos')
    if (!path) return
    const ok = await guard(async () => {
      await api.replacePose(pose.id, path)
      return true
    })
    if (ok) toast('info', 'Photo replaced. Removing the background…')
  }

  return (
    <Modal title={`Edit photo of ${petName}`} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Editing tool"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'edges', label: 'Edges and details' },
            { value: 'brush', label: 'Touch up by hand' },
            { value: 'crop', label: 'Crop' },
          ]}
        />
        {working && (
          <div className="w-64" aria-live="polite">
            <p className="mb-1 text-xs text-muted">{job?.stage ?? 'Working…'}</p>
            <ProgressBar value={job?.progress ?? 0} label="Processing this photo" />
          </div>
        )}
      </div>

      {pose.status === 'failed' && (
        <div role="alert" className="mb-4 rounded-xl bg-warn-soft p-3 text-sm">
          {pose.error ?? 'Background removal failed.'}{' '}
          <Button className="ml-2 py-1" onClick={() => void guard(() => api.retryPose(pose.id))}>
            Try again
          </Button>
        </div>
      )}

      {tab === 'brush' ? (
        pose.status === 'ready' && pose.sourceUrl ? (
          <BackgroundEditor
            key={pose.maskUrl}
            pose={pose}
            onCancel={() => setTab('edges')}
            onSave={async (png) => {
              await api.saveMask(pose.id, png)
              toast('info', 'Saved. Updating the cut-out…')
              setTab('edges')
            }}
          />
        ) : (
          <p className="text-sm text-muted">Wait until the background has been removed, then touch it up here.</p>
        )
      ) : tab === 'crop' ? (
        <CropTool
          pose={pose}
          onCancel={() => setTab('edges')}
          onApply={async (crop) => {
            const ok = await guard(async () => {
              await api.cropPose(pose.id, crop)
              return true
            })
            if (ok) setTab('edges')
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <figure>
                <figcaption className="mb-1 text-xs font-medium text-muted">Before</figcaption>
                <div className={cx('flex h-72 items-center justify-center overflow-hidden rounded-xl', backdropClass('light'))}>
                  {pose.sourceUrl ? <img src={pose.sourceUrl} alt="Your photo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">Not ready yet</span>}
                </div>
              </figure>
              <figure>
                <figcaption className="mb-1 text-xs font-medium text-muted">After</figcaption>
                <PetPreview url={pose.cutoutUrl} name={petName} backdrop={backdrop} className={cx('h-72 p-2', working && 'opacity-60')} />
              </figure>
            </div>
            <Segmented label="Preview background" size="sm" value={backdrop} options={BACKDROPS} onChange={setBackdrop} />
            <p className="text-xs text-muted">Check the edges on both light and dark backgrounds: your desktop wallpaper could be either.</p>
          </div>

          <div className="space-y-5">
            <CommitRange
              label="Edge softness"
              value={pose.softness}
              min={0}
              max={6}
              step={0.25}
              left="Crisp"
              right="Soft"
              disabled={pose.status !== 'ready' || working}
              onCommit={(softness) => edit({ softness })}
            />
            <CommitRange
              label="Edge position"
              value={pose.edgeShift}
              min={-8}
              max={8}
              step={1}
              left="Tighter (less halo)"
              right="Looser (more fur)"
              disabled={pose.status !== 'ready' || working}
              onCommit={(edgeShift) => edit({ edgeShift })}
            />
            <AnimalPicker pose={pose} disabled={pose.status !== 'ready' || working} onChange={(keep) => edit({ keep })} />
            <label className="block">
              <span className="text-sm font-medium">What is {petName} doing in this photo?</span>
              <select
                className="mt-1.5 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm"
                value={pose.label ?? ''}
                onChange={(e) => meta({ label: (e.target.value || null) as Behavior | null })}
              >
                <option value="">Not sure / just a photo</option>
                {BEHAVIORS.filter((b) => !['wake', 'petted', 'held'].includes(b)).map((b) => (
                  <option key={b} value={b}>
                    {BEHAVIOR_LABELS[b]}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-muted">Photos labelled sitting, lying or sleeping are used when your pet rests.</span>
            </label>
            <div>
              <span className="text-sm font-medium">Facing</span>
              <div className="mt-1.5">
                <Segmented label="Which way the pet faces" size="sm" value={pose.facing} options={FACINGS.map((f) => ({ value: f, label: FACING_LABELS[f] }))} onChange={(facing) => meta({ facing })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <Button className="py-1.5" disabled={working} onClick={() => void replace()}>
                Replace photo…
              </Button>
              <Button variant="ghost" className="py-1.5" disabled={pose.status !== 'ready' || working} onClick={() => setConfirmReset(true)}>
                Undo all edits
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirmReset && (
        <ConfirmDialog
          title="Undo all edits?"
          body={<p>The cut-out goes back to the automatic result. Your touch-ups and edge settings for this photo are discarded.</p>}
          confirmLabel="Undo all edits"
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false)
            void guard(() => api.resetMask(pose.id))
          }}
        />
      )}
    </Modal>
  )
}
