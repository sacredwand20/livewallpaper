import { useEffect, useState } from 'react'
import { Droplets, Hand, Heart, MessageCircle, Utensils } from 'lucide-react'
import { NEEDS, NEED_LABELS, type CareAction, type Mood, type PetCare, type PetSummary } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Card, ProgressBar, SectionTitle } from '../ui'

const api = window.mypet

const MOOD_LABELS: Record<Mood, string> = { great: 'Feeling great', good: 'Content', okay: 'Okay', low: 'Could use some care' }

const ACTIONS: { action: CareAction; label: string; icon: typeof Heart }[] = [
  { action: 'feed', label: 'Feed', icon: Utensils },
  { action: 'water', label: 'Give water', icon: Droplets },
  { action: 'play', label: 'Play', icon: Heart },
  { action: 'pet', label: 'Pet', icon: Hand },
]

/** Optional needs for one pet, with buttons to look after it (works without care too: the pet reacts). */
export function CareCard({ pet }: { pet: Pick<PetSummary, 'id' | 'name' | 'isActive'> }) {
  const { guard, settings, navigate } = useApp()
  const [care, setCare] = useState<PetCare | null>(null)
  const mode = settings?.care.mode ?? 'off'

  useEffect(() => {
    void guard(async () => setCare(await api.getCare(pet.id)))
  }, [guard, pet.id, mode])

  const act = (action: CareAction): void => {
    void guard(async () => setCare(await api.careFor(pet.id, action)))
  }

  return (
    <Card>
      <SectionTitle
        hint={
          mode === 'off'
            ? `Pet care is off. ${pet.name} still reacts when it's on your desktop.`
            : `Needs change only while ${pet.name} is on your desktop. Nothing bad ever happens.`
        }
      >
        Care for {pet.name}
      </SectionTitle>
      {care && (
        <div className="mb-4">
          <p className="mb-2 text-sm font-medium" data-testid="care-mood">
            {MOOD_LABELS[care.mood]}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {NEEDS.map((n) => (
              <div key={n} data-testid={`need-${n}`} data-value={care.stats[n]}>
                <div className="mb-1 flex justify-between text-xs text-muted">
                  <span>{NEED_LABELS[n]}</span>
                  <span>{care.stats[n]}%</span>
                </div>
                <ProgressBar value={care.stats[n] / 100} label={`${NEED_LABELS[n]}: ${care.stats[n]}%`} />
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map(({ action, label, icon: Icon }) => (
          <Button key={action} onClick={() => act(action)}>
            <Icon size={16} aria-hidden="true" />
            {label}
          </Button>
        ))}
        {mode === 'off' && (
          <Button variant="ghost" onClick={() => navigate('settings')}>
            <MessageCircle size={16} aria-hidden="true" />
            Turn on pet care…
          </Button>
        )}
      </div>
      {!pet.isActive && <p className="mt-2 text-xs text-muted">Put {pet.name} on the desktop to see it react.</p>}
    </Card>
  )
}
