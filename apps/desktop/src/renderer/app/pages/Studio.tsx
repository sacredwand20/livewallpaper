import { useState, type DragEvent } from 'react'
import { ArrowLeft, Clapperboard, FileUp, Film } from 'lucide-react'
import { BEHAVIORS, VISUAL_KIND_LABELS, type Behavior, type VideoAnimationRequest } from '@mypet/shared-types'
import { usePet } from '../hooks'
import { useApp } from '../state'
import { Badge, Button, Card, PetPreview, SectionTitle, cx } from '../ui'
import { AnimationCard } from '../components/AnimationCard'
import { AnimationEditor } from '../components/AnimationEditor'
import { BehaviorTable } from '../components/BehaviorTable'
import { GenerateCard } from '../components/GenerateCard'
import { ImportAnimationDialog } from '../components/ImportAnimationDialog'
import { VideoCard } from '../components/VideoCard'
import { VideoClipDialog } from '../components/VideoClipDialog'

const api = window.mypet

/** Animation Studio: turn the pet's videos into animations, check them, and choose what they're for. */
export function StudioPage() {
  const { route, navigate, pets } = useApp()
  if (!route.petId) {
    const own = pets.filter((p) => p.origin === 'user')
    return (
      <div>
        <h1 className="text-2xl font-semibold">Animation Studio</h1>
        <p className="mt-1 text-sm text-muted">Make real movement from your own videos, or import animations you already have. Choose a pet to start.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {own.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => navigate({ page: 'studio', petId: p.id })}
              className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 text-left hover:bg-soft"
            >
              <PetPreview url={p.previewUrl} name={p.name} className="size-16 shrink-0 p-1" />
              <span>
                <span className="block font-medium">{p.name}</span>
                <span className="text-xs text-muted">
                  {p.animationCount} animation{p.animationCount === 1 ? '' : 's'}
                </span>
              </span>
            </button>
          ))}
          {own.length === 0 && (
            <Card>
              <p className="text-sm">Create your pet first. Then come back here to add videos of it.</p>
              <Button variant="primary" className="mt-3" onClick={() => navigate('create')}>
                Create My Pet
              </Button>
            </Card>
          )}
        </div>
      </div>
    )
  }
  return <PetStudio petId={route.petId} />
}

function PetStudio({ petId }: { petId: string }) {
  const { navigate } = useApp()
  const { pet, error } = usePet(petId)
  const [clip, setClip] = useState<{ mediaId: string; initial: VideoAnimationRequest | null } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)

  if (error) {
    return (
      <Card>
        <p role="alert" className="text-sm">
          {error}
        </p>
        <Button className="mt-3" onClick={() => navigate('studio')}>
          Back
        </Button>
      </Card>
    )
  }
  if (!pet) return <p className="text-sm text-muted">Loading…</p>
  if (pet.origin === 'builtin') {
    return (
      <Card>
        <p className="text-sm">Sample pets can't be changed. Create your own pet to make animations.</p>
        <Button className="mt-3" onClick={() => navigate('create')}>
          Create My Pet
        </Button>
      </Card>
    )
  }

  const videos = pet.media.filter((m) => m.kind === 'video')
  const usedFor = (id: string): Behavior[] => BEHAVIORS.filter((b) => pet.behaviors[b]?.kind === 'animation' && pet.behaviors[b]?.id === id)
  const clipMedia = clip ? videos.find((v) => v.id === clip.mediaId) : undefined
  const editAnim = editing ? pet.animations.find((a) => a.id === editing && a.status === 'ready') : undefined
  const kind = VISUAL_KIND_LABELS[pet.visualKind]

  return (
    <div>
      <button type="button" onClick={() => navigate({ page: 'pet', petId: pet.id })} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft size={16} aria-hidden="true" />
        {pet.name}
      </button>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Animation Studio · {pet.name}</h1>
        <Badge tone={pet.visualKind === 'video' ? 'ok' : pet.visualKind === 'ai-generated' ? 'warn' : 'neutral'} title={kind.hint}>
          {kind.label}
        </Badge>
      </div>

      <Card className="mb-5">
        <SectionTitle hint="Short clips where your pet walks, sits, lies down or sleeps work best. MyPet copies the video; your original is not changed.">Videos</SectionTitle>
        <VideoDrop petId={pet.id} />
        {videos.length > 0 && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((m) => (
              <VideoCard key={m.id} media={m} onMake={() => setClip({ mediaId: m.id, initial: null })} />
            ))}
          </div>
        )}
      </Card>

      <GenerateCard pet={pet} />

      <Card className="mb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionTitle hint="New animations wait for you to check them. Your pet only uses animations you approve.">Animations</SectionTitle>
          <Button onClick={() => setImporting(true)}>
            <FileUp size={16} aria-hidden="true" />
            Import…
          </Button>
        </div>
        {pet.animations.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl bg-soft p-4 text-sm text-muted">
            <Clapperboard size={20} aria-hidden="true" />
            No animations yet. Add a video above and choose "Make an animation", or import one you have.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pet.animations.map((a) => (
              <AnimationCard key={a.id} anim={a} usedFor={usedFor(a.id)} onEdit={() => setEditing(a.id)} />
            ))}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle hint={pet.isActive ? 'Preview shows the behaviour on your desktop for a few seconds.' : 'Put your pet on the desktop to preview behaviours there.'}>
          Behaviours
        </SectionTitle>
        <BehaviorTable pet={pet} />
      </Card>

      {clip && clipMedia && <VideoClipDialog petId={pet.id} media={clipMedia} initial={clip.initial} onClose={() => setClip(null)} />}
      {editAnim && (
        <AnimationEditor
          key={editAnim.id}
          pet={pet}
          anim={editAnim}
          onClose={() => setEditing(null)}
          onRemake={
            editAnim.request && videos.some((v) => v.id === editAnim.request?.mediaId)
              ? () => {
                  const req = editAnim.request
                  setEditing(null)
                  if (req) setClip({ mediaId: req.mediaId, initial: { ...req, name: `${req.name} (new)`.slice(0, 60) } })
                }
              : undefined
          }
        />
      )}
      {importing && <ImportAnimationDialog petId={pet.id} onClose={() => setImporting(false)} />}
    </div>
  )
}

function VideoDrop({ petId }: { petId: string }) {
  const { guard, toast } = useApp()
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const add = async (paths: string[]): Promise<void> => {
    if (!paths.length) return
    setBusy(true)
    const res = await guard(() => api.addVideos(petId, paths))
    setBusy(false)
    if (!res) return
    setProblems(res.problems)
    if (res.added) toast('info', res.added === 1 ? 'Video added.' : `${res.added} videos added.`)
  }
  const onDrop = (e: DragEvent): void => {
    e.preventDefault()
    setOver(false)
    void add([...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean))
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
        className={cx('flex flex-wrap items-center gap-4 rounded-2xl border-2 border-dashed p-4 transition-colors', over ? 'border-accent bg-soft' : 'border-line')}
      >
        <Film size={24} className="text-muted" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{busy ? 'Adding and reading the video…' : 'Drop videos of your pet here'}</p>
          <p className="text-xs text-muted">MP4, MOV, WebM or AVI, up to 10 minutes. You choose which part becomes an animation.</p>
        </div>
        <Button disabled={busy} onClick={() => void api.pickFiles('videos').then(add)}>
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
