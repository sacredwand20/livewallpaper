import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Cpu, Sparkles } from 'lucide-react'
import { PHOTO_MOTIONS, VISUAL_KIND_LABELS, type EngineStatus, type PhotoMotion, type PoseInfo } from '@mypet/shared-types'
import { usePet } from '../hooks'
import { useApp } from '../state'
import { BACKDROPS, Badge, Button, Card, PetPreview, Segmented, cx, type Backdrop } from '../ui'
import { PhotoDrop } from '../components/PhotoDrop'
import { PoseCard } from '../components/PoseCard'
import { PoseEditor } from '../components/PoseEditor'
import { ProfileForm, emptyProfile } from '../components/ProfileForm'
import { PageHeader } from './Home'

const api = window.mypet

const STEPS = ['About your pet', 'Photos', 'Check the cut-out', 'Bring to life'] as const

export const MOTION_INFO: Record<PhotoMotion, { label: string; hint: string }> = {
  static: { label: 'Still photo', hint: 'Your photo, exactly as it is. Uses almost no power.' },
  breathing: { label: 'Gentle breathing', hint: 'A slow, subtle breathing movement. Simulated, not filmed.' },
  lively: { label: 'Lively', hint: 'Breathing plus small head-and-body sways. Simulated, not filmed.' },
}

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex flex-wrap gap-2" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === step ? 'step' : undefined}
          className={cx(
            'flex items-center gap-2 rounded-full px-3 py-1.5 text-sm',
            i === step ? 'bg-accent text-accent-ink' : i < step ? 'bg-ok-soft text-ok' : 'bg-soft text-muted',
          )}
        >
          <span className="grid size-5 place-items-center rounded-full bg-card/30 text-xs font-semibold">{i < step ? <Check size={12} aria-hidden="true" /> : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  )
}

/** Simulated movement preview, the same as on the desktop (CSS version). */
export function MotionPreview({ url, name, motion, backdrop = 'checker', className }: { url: string | null; name: string; motion: PhotoMotion; backdrop?: Backdrop; className?: string }) {
  return (
    <div className={cx('motion-preview', `motion-${motion}`, className)}>
      <PetPreview url={url} name={name} backdrop={backdrop} className="h-full p-3" />
    </div>
  )
}

function EngineNotice() {
  const [status, setStatus] = useState<EngineStatus | null>(null)
  useEffect(() => {
    let alive = true
    void api.engineStatus().then((s) => alive && setStatus(s))
    return () => {
      alive = false
    }
  }, [])
  if (!status) return null
  return (
    <p className={cx('mb-4 flex items-start gap-2 rounded-xl p-3 text-sm', status.available ? 'bg-ok-soft' : 'bg-warn-soft')} role={status.available ? undefined : 'alert'}>
      <Cpu size={16} className={cx('mt-0.5 shrink-0', status.available ? 'text-ok' : 'text-warn')} aria-hidden="true" />
      {status.message}
    </p>
  )
}

export function CreatePetPage() {
  const { route, navigate, guard, toast, refreshPets } = useApp()
  const petId = route.page === 'create' ? route.petId : undefined
  const { pet } = usePet(petId)
  const [step, setStep] = useState(petId ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [backdrop, setBackdrop] = useState<Backdrop>('checker')
  const [motion, setMotion] = useState<PhotoMotion>('breathing')

  useEffect(() => {
    if (pet) setMotion(pet.behavior.photoMotion)
  }, [pet?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const poses = pet?.poses ?? []
  const ready = poses.filter((p) => p.status === 'ready')
  const processing = poses.some((p) => p.status === 'pending')
  const main: PoseInfo | undefined = poses.find((p) => p.isMain && p.status === 'ready') ?? ready[0]
  const editingPose = poses.find((p) => p.id === editing)

  const createProfile = async (profile: Parameters<typeof api.createPet>[0]): Promise<void> => {
    setBusy(true)
    const created = await guard(() => (petId ? api.updatePetProfile(petId, profile) : api.createPet(profile)))
    setBusy(false)
    if (!created) return
    navigate({ page: 'create', petId: created.id })
    void refreshPets()
    setStep(1)
  }

  const finish = async (): Promise<void> => {
    if (!pet) return
    setBusy(true)
    const ok = await guard(async () => {
      await api.updatePetBehavior(pet.id, { photoMotion: motion })
      await api.setPetActive(pet.id, true)
      return true
    })
    setBusy(false)
    if (!ok) return
    toast('info', `${pet.name} is on your desktop now.`)
    navigate({ page: 'pet', petId: pet.id })
  }

  return (
    <>
      <PageHeader title="Create My Pet" subtitle="Everything is processed on this computer. Your photos are never uploaded." />
      <Stepper step={step} />

      {step === 0 && (
        <Card>
          <ProfileForm
            key={pet?.id ?? 'new'}
            initial={pet?.profile ?? emptyProfile()}
            submitLabel={petId ? 'Save and continue' : 'Continue'}
            busy={busy}
            compact
            autoFocus
            onSubmit={(p) => void createProfile(p)}
          />
        </Card>
      )}

      {step === 1 && pet && (
        <Card>
          <h2 className="text-lg font-semibold">Add photos of {pet.name}</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            Pick a sharp photo where {pet.name} is fully visible, ideally from the side. Photos of {pet.name} sitting, lying down or sleeping
            are used for those poses later.
          </p>
          <EngineNotice />
          <PhotoDrop petId={pet.id} />
          {poses.length > 0 && (
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {poses.map((p) => (
                <li key={p.id}>
                  <PoseCard pose={p} petName={pet.name} onEdit={() => setEditing(p.id)} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(0)}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back
            </Button>
            <div className="flex items-center gap-3">
              {processing && <span className="text-sm text-muted">You can continue while photos are still processing.</span>}
              <Button variant="primary" disabled={!ready.length} onClick={() => setStep(2)}>
                Next
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step === 2 && pet && main && (
        <Card>
          <h2 className="text-lg font-semibold">Does this look right?</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            This is {pet.name}'s main photo with the background removed. Look closely at ears, whiskers, tail and paws. If anything is missing
            or some background is left, fix it with Edit.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {BACKDROPS.map((b) => (
              <figure key={b.value}>
                <PetPreview url={main.cutoutUrl} name={pet.name} backdrop={b.value} className="h-64 p-2" />
                <figcaption className="mt-1 text-center text-xs text-muted">On a {b.label.toLowerCase()} background</figcaption>
              </figure>
            ))}
          </div>
          {ready.length > 1 && (
            <>
              <h3 className="mt-6 mb-2 text-sm font-semibold">All photos</h3>
              <p className="mb-3 text-xs text-muted">Choose the main photo (shown most of the time). Use Edit to say what {pet.name} is doing in each photo.</p>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {poses.map((p) => (
                  <li key={p.id}>
                    <PoseCard pose={p} petName={pet.name} onEdit={() => setEditing(p.id)} />
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(1)}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back
            </Button>
            <div className="flex gap-2">
              <Button onClick={() => setEditing(main.id)}>Fix the edges…</Button>
              <Button variant="primary" onClick={() => setStep(3)}>
                Looks good
                <ArrowRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step === 3 && pet && main && (
        <Card>
          <h2 className="text-lg font-semibold">How should {pet.name} move?</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            With photos only, movement is simulated: {pet.name} won't really walk. For real movement, add a video of {pet.name} later from{' '}
            {pet.name}'s page.
          </p>
          <div className="grid gap-6 md:grid-cols-[1fr_280px]">
            <div className="space-y-2">
              {PHOTO_MOTIONS.map((m) => (
                <label key={m} className={cx('flex cursor-pointer gap-3 rounded-xl border p-3', motion === m ? 'border-accent bg-soft' : 'border-line hover:bg-soft')}>
                  <input type="radio" name="motion" checked={motion === m} onChange={() => setMotion(m)} className="mt-1" />
                  <span>
                    <span className="text-sm font-medium">{MOTION_INFO[m].label}</span>
                    <span className="block text-xs text-muted">{MOTION_INFO[m].hint}</span>
                  </span>
                </label>
              ))}
              <p className="pt-2">
                <Badge tone="neutral" title={VISUAL_KIND_LABELS[motion === 'static' ? 'static-photo' : 'simulated-photo'].hint}>
                  <Sparkles size={12} aria-hidden="true" />
                  {VISUAL_KIND_LABELS[motion === 'static' ? 'static-photo' : 'simulated-photo'].label}
                </Badge>
              </p>
            </div>
            <div>
              <MotionPreview url={main.cutoutUrl} name={pet.name} motion={motion} backdrop={backdrop} className="h-64" />
              <div className="mt-2 flex justify-center">
                <Segmented label="Preview background" size="sm" value={backdrop} options={BACKDROPS} onChange={setBackdrop} />
              </div>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(2)}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back
            </Button>
            <div className="flex gap-2">
              <Button onClick={() => navigate({ page: 'pet', petId: pet.id })}>Not now</Button>
              <Button variant="primary" disabled={busy} onClick={() => void finish()}>
                Put {pet.name} on my desktop
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step >= 2 && pet && !main && (
        <Card>
          <p className="text-sm">None of {pet.name}'s photos are ready yet.</p>
          <Button className="mt-3" onClick={() => setStep(1)}>
            Back to photos
          </Button>
        </Card>
      )}

      {step > 0 && petId && !pet && <p className="text-sm text-muted">Loading…</p>}

      {editingPose && pet && <PoseEditor pose={editingPose} petName={pet.name} onClose={() => setEditing(null)} />}
    </>
  )
}
