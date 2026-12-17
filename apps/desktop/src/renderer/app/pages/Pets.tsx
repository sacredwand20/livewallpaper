import { useState } from 'react'
import { PackageOpen, Plus } from 'lucide-react'
import { VISUAL_KIND_LABELS } from '@mypet/shared-types'
import { useApp } from '../state'
import { Badge, Button, Card, ConfirmDialog, PetPreview, StatusBadge } from '../ui'
import { PageHeader } from './Home'

export function PetsPage() {
  const { pets, settings, guard, navigate, refreshPets, toast } = useApp()
  const [importing, setImporting] = useState(false)
  const [duplicate, setDuplicate] = useState<{ existingName: string; packageName: string } | null>(null)
  const finishImport = async (run: () => ReturnType<typeof window.mypet.importPet>): Promise<void> => {
    setImporting(true)
    const r = await guard(run)
    setImporting(false)
    if (!r) return
    if (r.status === 'duplicate') setDuplicate(r)
    if (r.status === 'imported') {
      toast('info', `${r.name} was added to your pets.`)
      await refreshPets()
      navigate({ page: 'pet', petId: r.petId })
    }
  }
  const visible = settings?.display.petVisible ?? true
  const setActive = async (id: string, on: boolean): Promise<void> => {
    await guard(() => window.mypet.setPetActive(id, on))
    await refreshPets()
  }

  return (
    <>
      <PageHeader title="My Pets" subtitle="Choose which pets appear on your desktop. You can have more than one." />
      <div className="-mt-3 mb-5 flex justify-end">
        <Button variant="ghost" onClick={() => void finishImport(() => window.mypet.importPet())} disabled={importing}>
          <PackageOpen size={18} aria-hidden="true" />
          {importing ? 'Importing…' : 'Import a pet…'}
        </Button>
      </div>
      {duplicate && (
        <ConfirmDialog
          title="Already in your pets?"
          body={`${duplicate.packageName} looks like ${duplicate.existingName}, who is already in your pets (same pet or the same photos and videos). Nothing was changed. Add it again as a separate pet?`}
          confirmLabel="Add as a separate pet"
          onCancel={() => setDuplicate(null)}
          onConfirm={() => {
            setDuplicate(null)
            void finishImport(() => window.mypet.importPendingPet())
          }}
        />
      )}
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {pets.map((p) => (
          <li key={p.id}>
            <Card className="flex h-full flex-col p-4">
              <button type="button" className="text-left" onClick={() => navigate({ page: 'pet', petId: p.id })} aria-label={`Open ${p.name}`}>
                <PetPreview url={p.previewUrl} name={p.name} className="h-44 p-2" />
              </button>
              <div className="mt-3 flex items-center justify-between gap-2">
                <h2 className="truncate text-base font-semibold">{p.name}</h2>
                {p.origin === 'builtin' && <span className="text-xs text-muted">Sample</span>}
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {p.ready && <Badge title={VISUAL_KIND_LABELS[p.visualKind].hint}>{VISUAL_KIND_LABELS[p.visualKind].label}</Badge>}
                {p.processing && <Badge tone="warn">Processing…</Badge>}
                {!p.ready && !p.processing && <Badge tone="warn">Needs a photo</Badge>}
              </div>
              {p.note && <p className="mt-1 text-sm text-muted">{p.note}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                {p.isActive ? (
                  <>
                    {visible && !p.isHidden ? <StatusBadge>On your desktop</StatusBadge> : <Badge tone="warn">Hidden</Badge>}
                    <Button variant="ghost" className="ml-auto px-3 py-1.5" onClick={() => void setActive(p.id, false)}>
                      Remove
                    </Button>
                  </>
                ) : p.ready ? (
                  <Button variant="primary" onClick={() => void setActive(p.id, true)}>
                    Put on desktop
                  </Button>
                ) : (
                  <Button onClick={() => navigate({ page: 'pet', petId: p.id })}>Continue setting up</Button>
                )}
              </div>
            </Card>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => navigate('create')}
            className="flex h-full min-h-72 w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line p-6 text-center hover:bg-soft"
          >
            <Plus size={28} className="text-muted" aria-hidden="true" />
            <span className="text-sm font-medium">Create a pet from your own photos</span>
          </button>
        </li>
      </ul>
    </>
  )
}
