import { Camera, MousePointer2, Move, PawPrint, Scaling } from 'lucide-react'
import type { AppPage } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Card, ComingBadge, Kbd, PetPreview, SectionTitle, StatusBadge, Switch } from '../ui'

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </header>
  )
}

export function HomePage({ onNavigate }: { onNavigate: (p: AppPage) => void }) {
  const { activePet, pets, settings, info, updateSettings, activatePet, resetPlacement } = useApp()
  const sample = pets.find((p) => p.origin === 'builtin')
  const visible = settings?.display.petVisible ?? true

  return (
    <>
      <PageHeader title="Your pet, on your desktop" subtitle="Everything happens on this computer. No account, no uploads." />

      <Card className="mb-5">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-md">
            <h2 className="text-lg font-semibold">Create My Pet</h2>
            <p className="mt-1 text-sm text-muted">
              Choose a photo of your pet. The background is removed automatically, right here on your computer, and your
              pet appears on your desktop.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled aria-describedby="create-soon">
                <Camera size={18} aria-hidden="true" />
                Create My Pet
              </Button>
              <span id="create-soon">
                <ComingBadge>Coming in the next update (milestone 1B)</ComingBadge>
              </span>
            </div>
          </div>
          {sample && !sample.isActive && (
            <div className="rounded-xl bg-soft p-4 text-sm">
              <p className="font-medium">Want to see how it works?</p>
              <p className="mt-0.5 mb-3 text-muted">Put the sample cat on your desktop.</p>
              <Button onClick={() => void activatePet(sample.id)}>
                <PawPrint size={18} aria-hidden="true" />
                Try the sample pet
              </Button>
            </div>
          )}
        </div>
      </Card>

      <Card className="mb-5">
        <SectionTitle>On your desktop</SectionTitle>
        {activePet ? (
          <div className="flex flex-wrap gap-6">
            <PetPreview url={activePet.previewUrl} name={activePet.name} className="h-40 w-52 p-2" />
            <div className="min-w-64 flex-1">
              <div className="flex items-center gap-3">
                <h3 className="text-base font-semibold">{activePet.name}</h3>
                {visible ? <StatusBadge>On your desktop</StatusBadge> : <ComingBadge>Hidden</ComingBadge>}
              </div>
              {activePet.note && <p className="mt-1 text-sm text-muted">{activePet.note}</p>}
              <Switch
                label="Show on desktop"
                checked={visible}
                onChange={(v) => void updateSettings({ display: { petVisible: v } })}
              />
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void resetPlacement()}>Bring back to default spot</Button>
                <Button variant="ghost" onClick={() => onNavigate('settings')}>
                  Size and display settings
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">No pet on your desktop yet.</p>
        )}
      </Card>

      <Card>
        <SectionTitle>Good to know</SectionTitle>
        <ul className="grid gap-4 text-sm sm:grid-cols-2">
          <li className="flex gap-3">
            <Move size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>Drag your pet to move it. It remembers where you leave it.</span>
          </li>
          <li className="flex gap-3">
            <Scaling size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              Hold <Kbd>Ctrl</Kbd> and scroll over your pet to make it bigger or smaller.
            </span>
          </li>
          <li className="flex gap-3">
            <MousePointer2 size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>Right-click your pet for more options. Clicks next to your pet reach the desktop as usual.</span>
          </li>
          <li className="flex gap-3">
            <PawPrint size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              Lost your pet? Press <Kbd>{info?.recoveryShortcut ?? 'Ctrl + Alt + Shift + P'}</Kbd> to bring it back.
            </span>
          </li>
        </ul>
      </Card>
    </>
  )
}
