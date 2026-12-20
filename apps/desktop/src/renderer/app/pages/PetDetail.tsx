import { useState } from 'react'
import { ArrowLeft, Clapperboard, Copy, Eye, EyeOff, Monitor, MonitorOff, PackageOpen, Trash2 } from 'lucide-react'
import { PHOTO_MOTIONS, VISUAL_KIND_LABELS, type PetDetail, type PhotoMotion } from '@mypet/shared-types'
import { usePet } from '../hooks'
import { useApp } from '../state'
import { Badge, Button, Card, ConfirmDialog, SectionTitle, StatusBadge, cx } from '../ui'
import { PhotoDrop } from '../components/PhotoDrop'
import { PoseCard } from '../components/PoseCard'
import { PoseEditor } from '../components/PoseEditor'
import { ProfileForm } from '../components/ProfileForm'
import { DesktopBehaviorCard } from '../components/DesktopBehaviorCard'
import { CareCard } from '../components/CareCard'
import { SoundsCard } from '../components/SoundsCard'
import { MOTION_INFO, MotionPreview } from './CreatePet'

const api = window.mypet

export function PetDetailPage() {
  const { route, navigate, guard, toast, settings, refreshPets } = useApp()
  const { pet, error, reload } = usePet(route.petId)
  const [editing, setEditing] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)
  const [exporting, setExporting] = useState(false)

  if (error) {
    return (
      <Card>
        <p role="alert" className="text-sm">
          {error}
        </p>
        <Button className="mt-3" onClick={() => navigate('pets')}>
          Back to My Pets
        </Button>
      </Card>
    )
  }
  if (!pet) return <p className="text-sm text-muted">Loading…</p>

  const builtin = pet.origin === 'builtin'
  const visible = settings?.display.petVisible ?? true
  const ready = pet.poses.some((p) => p.status === 'ready') || pet.animations.some((a) => a.status === 'ready' && a.approved)
  const main = pet.poses.find((p) => p.isMain) ?? pet.poses[0]
  const editingPose = pet.poses.find((p) => p.id === editing)
  const kind = VISUAL_KIND_LABELS[pet.visualKind]

  const setActive = async (on: boolean): Promise<void> => {
    const ok = await guard(async () => {
      await api.setPetActive(pet.id, on)
      return true
    })
    if (ok) toast('info', on ? `${pet.name} is on your desktop.` : `${pet.name} left your desktop.`)
  }
  const setMotion = (photoMotion: PhotoMotion): void => {
    void guard(() => api.updatePetBehavior(pet.id, { photoMotion }))
  }
  const duplicate = async (): Promise<void> => {
    const copy = await guard(() => api.duplicatePet(pet.id))
    if (!copy) return
    toast('info', `Made ${copy.name}. Changes to one pet don't affect the other.`)
    await refreshPets()
    navigate({ page: 'pet', petId: copy.id })
  }
  const exportPet = async (): Promise<void> => {
    setExporting(true)
    const r = await guard(() => api.exportPet(pet.id))
    setExporting(false)
    if (r?.file) toast('info', `${pet.name} was exported (${r.files} files). Open the file with Import a pet in MyPet on any computer.`)
  }
  const remove = async (): Promise<void> => {
    setConfirmDelete(false)
    const ok = await guard(async () => {
      await api.deletePet(pet.id)
      return true
    })
    if (!ok) return
    toast('info', `${pet.name} was deleted.`)
    await refreshPets()
    navigate('pets')
  }

  return (
    <>
      <button type="button" onClick={() => navigate('pets')} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
        <ArrowLeft size={16} aria-hidden="true" />
        My Pets
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{pet.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge title={kind.hint}>{kind.label}</Badge>
            {builtin && <Badge>Sample pet</Badge>}
            {pet.isActive && !pet.isHidden && visible && <StatusBadge>On your desktop</StatusBadge>}
            {pet.isActive && (pet.isHidden || !visible) && <Badge tone="warn">Hidden</Badge>}
          </div>
          <p className="mt-2 max-w-xl text-sm text-muted">{kind.hint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pet.isActive ? (
            <>
              <Button onClick={() => void guard(() => api.setPetHidden(pet.id, !pet.isHidden))}>
                {pet.isHidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                {pet.isHidden ? 'Show' : 'Hide for now'}
              </Button>
              <Button onClick={() => void setActive(false)}>
                <MonitorOff size={16} aria-hidden="true" />
                Remove from desktop
              </Button>
            </>
          ) : (
            <Button variant="primary" disabled={!ready} title={ready ? undefined : 'Add a photo first'} onClick={() => void setActive(true)}>
              <Monitor size={16} aria-hidden="true" />
              Put on desktop
            </Button>
          )}
        </div>
      </header>

      <Card className="mb-5">
        <SectionTitle hint={builtin ? 'Sample pets come with the app and cannot be changed.' : `Each photo becomes a pose. Your original files are not changed.`}>
          Photos
        </SectionTitle>
        {!builtin && <PhotoDrop petId={pet.id} compact />}
        {pet.poses.length > 0 ? (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {pet.poses.map((p) => (
              <li key={p.id}>
                {builtin ? (
                  <div className="rounded-2xl border border-line p-3">
                    <img src={p.thumbUrl ?? ''} alt={pet.name} className="checker h-36 w-full rounded-xl object-contain p-1.5" />
                  </div>
                ) : (
                  <PoseCard pose={p} petName={pet.name} onEdit={() => setEditing(p.id)} />
                )}
              </li>
            ))}
          </ul>
        ) : (
          !builtin && <p className="mt-4 text-sm text-muted">No photos yet. Add one to bring {pet.name} to your desktop.</p>
        )}
      </Card>

      {!builtin && (
        <Card className="mb-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Real movement</h2>
              <p className="mt-0.5 max-w-xl text-sm text-muted">
                {animSummary(pet.animations)} Make animations from videos of {pet.name} in the Animation Studio, then choose what each one is for.
              </p>
            </div>
            <Button onClick={() => navigate({ page: 'studio', petId: pet.id })}>
              <Clapperboard size={16} aria-hidden="true" />
              Open Animation Studio
            </Button>
          </div>
        </Card>
      )}

      {main?.cutoutUrl && !pet.animations.some((a) => a.status === 'ready' && a.approved) && (
        <Card className="mb-5">
          <SectionTitle hint="Movement made from photos is simulated. It is not real walking.">Movement</SectionTitle>
          <div className="grid gap-6 md:grid-cols-[1fr_240px]">
            <div className="space-y-2" role="radiogroup" aria-label="Photo movement">
              {PHOTO_MOTIONS.map((m) => (
                <label key={m} className={cx('flex cursor-pointer gap-3 rounded-xl border p-3', pet.behavior.photoMotion === m ? 'border-accent bg-soft' : 'border-line hover:bg-soft')}>
                  <input type="radio" name="detail-motion" checked={pet.behavior.photoMotion === m} onChange={() => setMotion(m)} className="mt-1" />
                  <span>
                    <span className="text-sm font-medium">{MOTION_INFO[m].label}</span>
                    <span className="block text-xs text-muted">{MOTION_INFO[m].hint}</span>
                  </span>
                </label>
              ))}
            </div>
            <MotionPreview url={main.cutoutUrl} name={pet.name} motion={pet.behavior.photoMotion} className="h-56" />
          </div>
        </Card>
      )}

      {!builtin && <DesktopBehaviorCard pet={pet} />}

      {!builtin && (
        <div className="mb-5">
          <SoundsCard pet={pet} onChange={() => void reload()} />
        </div>
      )}

      {ready && (
        <div className="mb-5">
          <CareCard pet={{ id: pet.id, name: pet.name, isActive: pet.isActive }} />
        </div>
      )}

      {!builtin && (
        <Card className="mb-5">
          <SectionTitle>Profile</SectionTitle>
          <ProfileForm
            key={pet.updatedAt}
            initial={pet.profile}
            submitLabel={savingProfile ? 'Saving…' : 'Save profile'}
            busy={savingProfile}
            compact
            onSubmit={(profile) => {
              setSavingProfile(true)
              void guard(() => api.updatePetProfile(pet.id, profile)).then((r) => {
                setSavingProfile(false)
                if (r) {
                  toast('info', 'Profile saved.')
                  void refreshPets()
                }
              })
            }}
          />
        </Card>
      )}

      {!builtin && (
        <Card>
          <SectionTitle hint="Makes a separate pet with its own copies of the photos, cut-outs, animations and settings. Handy for trying a different personality or look.">
            Duplicate {pet.name}
          </SectionTitle>
          <Button onClick={() => void duplicate()}>
            <Copy size={16} aria-hidden="true" />
            Duplicate {pet.name}
          </Button>
        </Card>
      )}

      {!builtin && (
        <Card>
          <SectionTitle hint="Saves this pet, with its photos, videos, animations, sounds and settings, in one .mypet file you can import on another computer or keep as a copy.">
            Export {pet.name}
          </SectionTitle>
          <Button onClick={() => void exportPet()} disabled={exporting}>
            <PackageOpen size={16} aria-hidden="true" />
            {exporting ? 'Exporting…' : `Export ${pet.name}…`}
          </Button>
        </Card>
      )}

      {!builtin && (
        <Card>
          <SectionTitle hint="Deletes the pet and MyPet's copies of its photos and videos. Your original files elsewhere on this computer are kept.">
            Delete {pet.name}
          </SectionTitle>
          <Button onClick={() => setConfirmDelete(true)}>
            <Trash2 size={16} aria-hidden="true" />
            Delete {pet.name}…
          </Button>
        </Card>
      )}

      {editingPose && <PoseEditor pose={editingPose} petName={pet.name} onClose={() => setEditing(null)} />}
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${pet.name}?`}
          danger
          confirmLabel={`Delete ${pet.name}`}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void remove()}
          body={
            <>
              <p>
                This permanently deletes {pet.name}'s profile, cut-outs and animations, and the copies of {pet.media.length === 1 ? '1 photo or video' : `${pet.media.length} photos and videos`} that
                MyPet made. It can't be undone.
              </p>
              <p className="text-muted">The original files you chose from your computer are not deleted.</p>
            </>
          }
        />
      )}
    </>
  )
}

function animSummary(anims: PetDetail['animations']): string {
  const approved = anims.filter((a) => a.status === 'ready' && a.approved).length
  const waiting = anims.filter((a) => a.status === 'ready' && !a.approved).length
  const working = anims.filter((a) => a.status === 'pending').length
  if (!anims.length) return 'No animations yet.'
  const parts = [`${approved} in use`]
  if (waiting) parts.push(`${waiting} to check`)
  if (working) parts.push(`${working} being made`)
  return `${parts.join(', ')}.`
}
