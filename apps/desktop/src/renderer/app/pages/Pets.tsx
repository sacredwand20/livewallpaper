import { ImagePlus } from 'lucide-react'
import { useApp } from '../state'
import { Button, Card, ComingBadge, PetPreview, StatusBadge } from '../ui'
import { PageHeader } from './Home'

export function PetsPage() {
  const { pets, settings, activatePet } = useApp()
  const visible = settings?.display.petVisible ?? true

  return (
    <>
      <PageHeader title="My Pets" subtitle="Pick which pet appears on your desktop." />
      <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {pets.map((p) => (
          <li key={p.id}>
            <Card className="flex h-full flex-col p-4">
              <PetPreview url={p.previewUrl} name={p.name} className="h-44 p-2" />
              <div className="mt-3 flex items-center justify-between gap-2">
                <h2 className="truncate text-base font-semibold">{p.name}</h2>
                {p.origin === 'builtin' && <span className="text-xs text-muted">Sample</span>}
              </div>
              {p.note && <p className="mt-1 text-sm text-muted">{p.note}</p>}
              <div className="mt-auto pt-4">
                {p.isActive ? (
                  <StatusBadge>{visible ? 'On your desktop' : 'Chosen (hidden)'}</StatusBadge>
                ) : (
                  <Button variant="primary" onClick={() => void activatePet(p.id)}>
                    Put on desktop
                  </Button>
                )}
              </div>
            </Card>
          </li>
        ))}
        <li>
          <div className="flex h-full min-h-72 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-line p-6 text-center">
            <ImagePlus size={28} className="text-muted" aria-hidden="true" />
            <p className="text-sm font-medium">Add a pet from your own photos</p>
            <ComingBadge>Coming in milestone 1B</ComingBadge>
          </div>
        </li>
      </ul>
    </>
  )
}
