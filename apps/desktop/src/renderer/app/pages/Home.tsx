import { useEffect, useState } from 'react'
import { Camera, Eye, EyeOff, MousePointer2, Move, PawPrint, Scaling } from 'lucide-react'
import { BEHAVIOR_LABELS, VISUAL_KIND_LABELS, type PetActivity } from '@mypet/shared-types'
import { useApp } from '../state'
import { Badge, Button, Card, Kbd, PetPreview, SectionTitle, StatusBadge, Switch } from '../ui'

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </header>
  )
}

export function HomePage() {
  const { pets, settings, info, updateSettings, activatePet, resetPlacement, navigate } = useApp()
  const sample = pets.find((p) => p.origin === 'builtin')
  const own = pets.filter((p) => p.origin === 'user')
  const onDesktop = pets.filter((p) => p.isActive)
  const visible = settings?.display.petVisible ?? true
  const activity = usePetActivity(onDesktop.length > 0)

  return (
    <>
      <PageHeader title="Your pet, on your desktop" subtitle="Everything happens on this computer. No account, no uploads." />

      <Card className="mb-5">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-md">
            <h2 className="text-lg font-semibold">{own.length ? 'Add another pet' : 'Create My Pet'}</h2>
            <p className="mt-1 text-sm text-muted">
              Choose a photo of your pet. The background is removed automatically, right here on your computer, and your
              pet appears on your desktop.
            </p>
            <div className="mt-4">
              <Button variant="primary" onClick={() => navigate('create')}>
                <Camera size={18} aria-hidden="true" />
                Create My Pet
              </Button>
            </div>
          </div>
          {sample && !sample.isActive && !own.length && (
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
        {onDesktop.length ? (
          <>
            <ul className="space-y-4">
              {onDesktop.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-5">
                  <PetPreview url={p.previewUrl} name={p.name} className="h-28 w-36 p-2" />
                  <div className="min-w-56 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold">{p.name}</h3>
                      {visible && !p.isHidden ? <StatusBadge>On your desktop</StatusBadge> : <Badge tone="warn">Hidden</Badge>}
                      <Badge title={VISUAL_KIND_LABELS[p.visualKind].hint}>{VISUAL_KIND_LABELS[p.visualKind].label}</Badge>
                    </div>
                    {p.note && <p className="mt-1 text-sm text-muted">{p.note}</p>}
                    {visible && !p.isHidden && activity[p.id] && (
                      <p className="mt-1 text-sm" data-testid="pet-activity">
                        Now: {activity[p.id]?.walking ? 'Walking around' : BEHAVIOR_LABELS[activity[p.id]!.behavior]}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button className="py-1.5" onClick={() => navigate({ page: 'pet', petId: p.id })}>
                        Open
                      </Button>
                      <Button className="py-1.5" onClick={() => void window.mypet.setPetHidden(p.id, !p.isHidden)}>
                        {p.isHidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                        {p.isHidden ? 'Show' : 'Hide'}
                      </Button>
                      <Button variant="ghost" className="py-1.5" onClick={() => void resetPlacement(p.id)}>
                        Bring back to default spot
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-3 border-t border-line">
              <Switch label="Show pets on desktop" checked={visible} onChange={(v) => void updateSettings({ display: { petVisible: v } })} />
            </div>
          </>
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

/** What the pets on the desktop are doing, refreshed every few seconds while this page is open. */
function usePetActivity(enabled: boolean): Record<string, PetActivity> {
  const [map, setMap] = useState<Record<string, PetActivity>>({})
  useEffect(() => {
    if (!enabled) return
    let live = true
    const load = (): void =>
      void window.mypet
        .petActivity()
        .then((list) => live && setMap(Object.fromEntries(list.map((a) => [a.petId, a]))))
        .catch(() => undefined)
    load()
    const t = setInterval(load, 3000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [enabled])
  return map
}
