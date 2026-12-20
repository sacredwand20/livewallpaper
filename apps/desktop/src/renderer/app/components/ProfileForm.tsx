import { useId, useState, type FormEvent } from 'react'
import {
  DEFAULT_PROFILE,
  PERSONALITIES,
  PERSONALITY_LABELS,
  PET_NAME_MAX,
  RESTING_SPOTS,
  SPECIES,
  type PetProfile,
} from '@mypet/shared-types'
import { Button, Field, cx, inputClass } from '../ui'

const SPECIES_LABELS: Record<(typeof SPECIES)[number], string> = {
  cat: 'Cat',
  dog: 'Dog',
  rabbit: 'Rabbit',
  'guinea-pig': 'Guinea pig',
  bird: 'Bird',
  other: 'Other',
}
const SPOT_LABELS: Record<(typeof RESTING_SPOTS)[number], string> = {
  taskbar: 'Near the taskbar',
  left: 'Left side of the screen',
  right: 'Right side of the screen',
  anywhere: 'Anywhere',
}

export function emptyProfile(): PetProfile {
  return { name: '', ...DEFAULT_PROFILE }
}

/** Pet profile fields. Only the name is required. */
export function ProfileForm({
  initial,
  submitLabel,
  onSubmit,
  busy,
  compact,
  autoFocus,
}: {
  initial: PetProfile
  submitLabel: string
  onSubmit: (p: PetProfile) => void
  busy?: boolean
  compact?: boolean
  autoFocus?: boolean
}) {
  const [p, setP] = useState<PetProfile>(initial)
  const [more, setMore] = useState(!compact)
  const [touched, setTouched] = useState(false)
  const id = useId()
  const set = <K extends keyof PetProfile>(k: K, v: PetProfile[K]): void => setP((cur) => ({ ...cur, [k]: v }))
  const nameError = touched && !p.name.trim() ? 'Give your pet a name.' : null
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    setTouched(true)
    if (!p.name.trim()) return
    onSubmit({ ...p, name: p.name.trim() })
  }
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your pet's name" htmlFor={`${id}-name`} hint={nameError ? <span className="text-warn">{nameError}</span> : undefined}>
          <input
            id={`${id}-name`}
            className={inputClass}
            value={p.name}
            maxLength={PET_NAME_MAX}
            autoFocus={autoFocus}
            aria-invalid={!!nameError}
            placeholder="e.g. Mochi"
            onChange={(e) => set('name', e.target.value)}
          />
        </Field>
        <Field label="Animal" htmlFor={`${id}-species`}>
          <select id={`${id}-species`} className={inputClass} value={p.species} onChange={(e) => set('species', e.target.value as PetProfile['species'])}>
            {SPECIES.map((s) => (
              <option key={s} value={s}>
                {SPECIES_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Personality</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {PERSONALITIES.map((k) => (
            <label
              key={k}
              className={cx(
                'cursor-pointer rounded-xl border px-3 py-2 text-sm transition-colors',
                p.personality === k ? 'border-accent bg-soft' : 'border-line hover:bg-soft',
              )}
            >
              <input type="radio" className="sr-only" name={`${id}-personality`} checked={p.personality === k} onChange={() => set('personality', k)} />
              <span className="font-medium">{PERSONALITY_LABELS[k].label}</span>
              <span className="block text-xs text-muted">{PERSONALITY_LABELS[k].hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {compact && (
        <button type="button" className="text-sm font-medium text-accent hover:underline" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? 'Fewer details' : 'More details (optional)'}
        </button>
      )}
      {more && (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Breed (optional)" htmlFor={`${id}-breed`}>
            <input id={`${id}-breed`} className={inputClass} value={p.breed ?? ''} maxLength={60} onChange={(e) => set('breed', e.target.value || null)} />
          </Field>
          <Field label="Gender (optional)" htmlFor={`${id}-sex`}>
            <select id={`${id}-sex`} className={inputClass} value={p.sex ?? ''} onChange={(e) => set('sex', (e.target.value || null) as PetProfile['sex'])}>
              <option value="">Not set</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="unknown">Unknown</option>
            </select>
          </Field>
          <Field label="Birthday (optional)" htmlFor={`${id}-bday`}>
            <input
              id={`${id}-bday`}
              type="date"
              className={inputClass}
              value={p.birthday ?? ''}
              min="1980-01-01"
              max="2100-12-31"
              onChange={(e) => set('birthday', e.target.value || null)}
            />
          </Field>
          <Field label="Age (optional)" htmlFor={`${id}-age`} hint="If you don't know the birthday, e.g. “about 3 years”.">
            <input id={`${id}-age`} className={inputClass} value={p.ageNote ?? ''} maxLength={40} onChange={(e) => set('ageNote', e.target.value || null)} />
          </Field>
          <Field label="How active?" htmlFor={`${id}-activity`} hint="Affects how often your pet moves around.">
            <input
              id={`${id}-activity`}
              type="range"
              min={1}
              max={5}
              step={1}
              value={p.activityLevel}
              onChange={(e) => set('activityLevel', Number(e.target.value))}
              aria-valuetext={['Very calm', 'Calm', 'Average', 'Active', 'Very active'][p.activityLevel - 1]}
            />
            <span className="text-xs text-muted">{['Very calm', 'Calm', 'Average', 'Active', 'Very active'][p.activityLevel - 1]}</span>
          </Field>
          <Field label="Favourite resting spot" htmlFor={`${id}-spot`}>
            <select id={`${id}-spot`} className={inputClass} value={p.restingSpot} onChange={(e) => set('restingSpot', e.target.value as PetProfile['restingSpot'])}>
              {RESTING_SPOTS.map((s) => (
                <option key={s} value={s}>
                  {SPOT_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes (optional)" htmlFor={`${id}-notes`}>
              <textarea id={`${id}-notes`} className={inputClass} rows={2} maxLength={500} value={p.notes ?? ''} onChange={(e) => set('notes', e.target.value || null)} />
            </Field>
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
