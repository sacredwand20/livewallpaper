import { useState } from 'react'
import { BEHAVIOR_LABELS, MAX_FAVORITES, MAX_MEALTIMES, WALK_SPEED_MAX, WALK_SPEED_MIN, type PetBehaviorSettings, type PetDetail } from '@mypet/shared-types'
import { useApp } from '../state'
import { Badge, Button, Card, SectionTitle, Slider, Switch, inputClass } from '../ui'

const api = window.mypet

const MOVEMENT_TEXT: Record<PetDetail['movement'], string> = {
  walks: 'Walks around using its own walking animation.',
  glides: 'Glides across the screen. This is simulated: it has no walking animation yet.',
  stays: 'Stays in one place.',
}

/** How a pet behaves on the desktop: moving, reactions and its daily routine. */
export function DesktopBehaviorCard({ pet }: { pet: PetDetail }) {
  const { guard } = useApp()
  const b = pet.behavior
  const hasWalk = pet.animations.some((a) => a.status === 'ready' && a.approved && pet.behaviors.walk?.id === a.id)
  const [meal, setMeal] = useState('12:00')
  const save = (patch: Partial<PetBehaviorSettings>): void => void guard(() => api.updatePetBehavior(pet.id, patch))
  const tricks = pet.abilities.filter((x) => x !== 'idle')

  return (
    <Card className="mb-5">
      <SectionTitle hint={`${pet.name} only does things it has its own photos or animations for.`}>On your desktop</SectionTitle>
      <div className="mb-3 flex flex-wrap gap-1.5" data-testid="abilities">
        <Badge tone="accent">{BEHAVIOR_LABELS.idle}</Badge>
        {tricks.map((x) => (
          <Badge key={x}>{BEHAVIOR_LABELS[x]}</Badge>
        ))}
      </div>
      <p className="text-sm text-muted" data-testid="movement">
        {MOVEMENT_TEXT[pet.movement]}
      </p>
      <div className="mt-2 divide-y divide-line">
        <Switch
          label="Walk around on its own"
          description={hasWalk ? undefined : 'Needs a walking animation (Animation Studio), or gliding below.'}
          checked={b.roam}
          onChange={(v) => save({ roam: v })}
        />
        {!hasWalk && (
          <Switch
            label="Glide when it has no walking animation"
            description="The photo slides across the screen. It is not real walking."
            checked={b.glideWhenNoWalk}
            onChange={(v) => save({ glideWhenNoWalk: v })}
          />
        )}
        <Switch label="Follow my mouse" description="Walks over to where your mouse is, now and then." checked={b.followMouse} disabled={pet.movement === 'stays'} onChange={(v) => save({ followMouse: v })} />
        <Switch label="React when I pet or double-click it" description="Stroke the mouse back and forth over it to pet it." checked={b.reactToMouse} onChange={(v) => save({ reactToMouse: v })} />
        <Switch label="Turn around by mirroring" description="Flips its picture when it walks the other way." checked={b.allowMirror} onChange={(v) => save({ allowMirror: v })} />
        <Slider label="Walking speed" value={b.walkSpeed} min={WALK_SPEED_MIN} max={WALK_SPEED_MAX} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onCommit={(walkSpeed) => save({ walkSpeed })} />
        <div className="py-3">
          <p className="text-sm font-medium">Favourite things to do</p>
          <p className="mt-0.5 text-sm text-muted">Chosen more often (up to {MAX_FAVORITES}). Only things {pet.name} has its own artwork for.</p>
          {tricks.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nothing to choose yet: add poses or animations first.</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Favourite things to do">
              {tricks.map((x) => {
                const on = b.favorites.includes(x)
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && b.favorites.length >= MAX_FAVORITES}
                    onClick={() => save({ favorites: on ? b.favorites.filter((f) => f !== x) : [...b.favorites, x] })}
                    className={`rounded-full border px-3 py-1 text-sm ${on ? 'border-accent bg-accent text-accent-ink' : 'border-line hover:bg-soft'} disabled:opacity-50`}
                  >
                    {BEHAVIOR_LABELS[x]}
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <Switch
          label="Daily routine"
          description="Livelier in the day, stretching in the morning, calmer in the evening, plus the bedtime and mealtimes below. Off: the same all day."
          checked={b.routines}
          onChange={(v) => save({ routines: v })}
        />
        <div className={b.routines ? 'py-3' : 'py-3 opacity-60'}>
          <Switch label="Bedtime" description="Mostly sleeps at these times (if it has sleeping artwork)." checked={b.bedtime !== null} onChange={(v) => save({ bedtime: v ? { from: '23:00', to: '07:00' } : null })} />
          {b.bedtime && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label htmlFor="bed-from">From</label>
              <input id="bed-from" type="time" className={inputClass + ' w-32'} value={b.bedtime.from} onChange={(e) => e.target.value && save({ bedtime: { from: e.target.value, to: b.bedtime?.to ?? '07:00' } })} />
              <label htmlFor="bed-to">to</label>
              <input id="bed-to" type="time" className={inputClass + ' w-32'} value={b.bedtime.to} onChange={(e) => e.target.value && save({ bedtime: { from: b.bedtime?.from ?? '23:00', to: e.target.value } })} />
            </div>
          )}
        </div>
        <div className={b.routines ? 'py-3' : 'py-3 opacity-60'}>
          <p className="text-sm font-medium">Mealtimes</p>
          <p className="mt-0.5 text-sm text-muted">Likes to eat and drink around these times (if it has artwork for it).</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {b.mealtimes.map((t) => (
              <Button key={t} onClick={() => save({ mealtimes: b.mealtimes.filter((x) => x !== t) })} aria-label={`Remove mealtime ${t}`}>
                {t} ×
              </Button>
            ))}
            {b.mealtimes.length < MAX_MEALTIMES && (
              <>
                <input type="time" aria-label="New mealtime" className={inputClass + ' w-32'} value={meal} onChange={(e) => setMeal(e.target.value)} />
                <Button disabled={!meal || b.mealtimes.includes(meal)} onClick={() => save({ mealtimes: [...b.mealtimes, meal].sort() })}>
                  Add
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}
