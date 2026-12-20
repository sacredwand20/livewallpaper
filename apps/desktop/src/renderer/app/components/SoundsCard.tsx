import { useState } from 'react'
import { Music, Trash2 } from 'lucide-react'
import { SOUND_EVENTS, SOUND_EVENT_LABELS, type PetDetail } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Card, ConfirmDialog, SectionTitle, Switch, inputClass } from '../ui'

const api = window.mypet

/** The pet's own sounds: add them, choose which plays when, mute the pet. */
export function SoundsCard({ pet, onChange }: { pet: PetDetail; onChange: () => void }) {
  const { guard, toast, settings } = useApp()
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null)
  const sounds = pet.media.filter((m) => m.kind === 'sound')
  const off = settings ? !settings.sound.enabled : false

  const add = async (): Promise<void> => {
    const [path] = await api.pickFiles('sound')
    if (!path) return
    setBusy(true)
    const ok = await guard(async () => {
      await api.importSound(pet.id, path)
      return true
    })
    setBusy(false)
    if (ok) {
      toast('info', 'Sound added. Choose when it plays below.')
      onChange()
    }
  }

  return (
    <Card>
      <SectionTitle
        hint={`Your own recordings of ${pet.name} (MP3, WAV, OGG, M4A or FLAC, up to 10 MB). They're copied into MyPet; your files aren't changed.${off ? ' Sounds are turned off in Settings.' : ''}`}
      >
        Sounds
      </SectionTitle>
      <Switch
        label={`Mute ${pet.name}`}
        checked={pet.behavior.muted}
        onChange={(muted) => void guard(() => api.updatePetBehavior(pet.id, { muted })).then(onChange)}
      />
      {sounds.length > 0 && (
        <ul aria-label="Sounds" className="my-3 divide-y divide-line">
          {sounds.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
              <Music size={16} aria-hidden="true" className="text-muted" />
              <span className="min-w-0 flex-1 truncate text-sm">{s.originalName}</span>
              {s.url && <audio controls preload="none" src={s.url} className="h-8" aria-label={`Play ${s.originalName}`} />}
              <Button variant="ghost" className="px-2 py-1.5" aria-label={`Delete ${s.originalName}`} onClick={() => setDeleting({ id: s.id, name: s.originalName })}>
                <Trash2 size={16} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button onClick={() => void add()} disabled={busy}>
        <Music size={16} aria-hidden="true" />
        {busy ? 'Adding…' : 'Add a sound…'}
      </Button>
      {sounds.length > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {SOUND_EVENTS.map((event) => {
            const id = `sound-${event}`
            return (
              <div key={event} className="flex flex-col gap-1">
                <label htmlFor={id} className="text-sm font-medium">
                  {SOUND_EVENT_LABELS[event]}
                </label>
                <select
                  id={id}
                  className={inputClass}
                  value={pet.behavior.sounds[event] ?? ''}
                  onChange={(e) => void guard(() => api.assignSound(pet.id, event, e.target.value || null)).then(onChange)}
                >
                  <option value="">No sound</option>
                  {sounds.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.originalName}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this sound?"
          confirmLabel="Delete sound"
          danger
          body={<p>MyPet's copy of "{deleting.name}" is deleted. Your own file is kept.</p>}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const d = deleting
            setDeleting(null)
            void guard(() => api.deleteMedia(d.id)).then(onChange)
          }}
        />
      )}
    </Card>
  )
}
