import { useCallback, useEffect, useState } from 'react'
import { History, Trash2 } from 'lucide-react'
import { HISTORY_KINDS, HISTORY_LABELS, HISTORY_RETENTION_DAYS, type HistoryEntry, type HistoryKind, type HistoryResult } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Card, ConfirmDialog, Field, SectionTitle, Segmented, Switch, inputClass } from '../ui'

const api = window.mypet

type Range = 'today' | 'week' | 'month' | 'custom'

const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const daysAgo = (n: number): string => {
  const d = new Date()
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n))
}

function rangeDates(range: Range, from: string, to: string): { from: string; to: string } {
  if (range === 'today') return { from: daysAgo(0), to: daysAgo(0) }
  if (range === 'week') return { from: daysAgo(6), to: daysAgo(0) }
  if (range === 'month') return { from: daysAgo(29), to: daysAgo(0) }
  return { from, to }
}

const shortDay = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
}

/** One line in the list, in plain words. */
function describe(e: HistoryEntry): string {
  const pet = e.petName ?? 'A pet'
  const times = e.count > 1 ? ` (${e.count} times)` : ''
  switch (e.kind) {
    case 'interaction':
      return `${e.detail === 'clicked' ? `You clicked ${pet}` : `You petted ${pet}`}${times}`
    case 'fed':
      return `${pet} had a meal`
    case 'water':
      return `${pet} had some water`
    case 'play':
      return e.detail && e.detail !== 'played' ? `${pet} played with the ${e.detail === 'laser' ? 'laser pointer' : e.detail === 'mouse' ? 'toy mouse' : e.detail}${times}` : `You played with ${pet}${times}`
    case 'rest':
      return `${pet} napped for ${e.minutes ?? 0} min while you were away`
    case 'focus':
      return `Focus session: ${e.minutes ?? 0} min`
    case 'reminder':
      return `Reminder done${e.detail && e.detail !== 'custom' ? ` (${e.detail})` : ''}`
    case 'task':
      return 'Task done'
  }
}

const hhmm = (iso: string): string => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/**
 * The activity history on the Activities page: totals for a day, a week or chosen dates, a small bar
 * per day, the latest entries, and the switches to turn it off, keep it shorter or clear it.
 */
export function HistoryCard() {
  const { settings, updateSettings, guard, pets, toast } = useApp()
  const [range, setRange] = useState<Range>('week')
  const [from, setFrom] = useState(daysAgo(6))
  const [to, setTo] = useState(daysAgo(0))
  const [kind, setKind] = useState<HistoryKind | ''>('')
  const [petId, setPetId] = useState('')
  const [result, setResult] = useState<HistoryResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  const load = useCallback(async () => {
    const dates = rangeDates(range, from, to)
    setLoading(true)
    try {
      await guard(async () => setResult(await api.historyQuery({ ...dates, kind: kind || null, petId: petId || null })))
    } finally {
      setLoading(false)
    }
  }, [guard, range, from, to, kind, petId])

  useEffect(() => {
    void load()
    return api.onActivitiesChanged(() => void load())
  }, [load])

  if (!settings) return null
  const hs = settings.history
  const totals = result?.summary.totals ?? {}
  const maxDay = Math.max(1, ...(result?.summary.days ?? []).map((d) => Object.values(d.counts).reduce((a, b) => a + (b ?? 0), 0)))
  const shownKinds = HISTORY_KINDS.filter((k) => (totals[k] ?? 0) > 0)

  return (
    <Card>
      <SectionTitle hint="What you and your pets did together, kept only on this computer. Nothing outside MyPet is recorded, and task and reminder texts aren't copied.">
        Activity history
      </SectionTitle>
      <Switch label="Keep an activity history" checked={hs.enabled} onChange={(v) => void updateSettings({ history: { enabled: v } })} />
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Segmented<Range>
          label="Dates"
          value={range}
          onChange={setRange}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'week', label: 'Last 7 days' },
            { value: 'month', label: 'Last 30 days' },
            { value: 'custom', label: 'Choose dates' },
          ]}
        />
        {range === 'custom' && (
          <>
            <Field label="From" htmlFor="history-from">
              <input id="history-from" type="date" className={inputClass} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
            </Field>
            <Field label="To" htmlFor="history-to">
              <input id="history-to" type="date" className={inputClass} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </Field>
          </>
        )}
        <Field label="Show" htmlFor="history-kind">
          <select id="history-kind" className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as HistoryKind | '')}>
            <option value="">Everything</option>
            {HISTORY_KINDS.map((k) => (
              <option key={k} value={k}>
                {HISTORY_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        {pets.length > 1 && (
          <Field label="Pet" htmlFor="history-pet">
            <select id="history-pet" className={inputClass} value={petId} onChange={(e) => setPetId(e.target.value)}>
              <option value="">All pets</option>
              {pets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      {!result ? (
        <p className="mt-4 text-sm text-muted">Loading…</p>
      ) : (
        <div className={loading ? 'opacity-70' : undefined} aria-busy={loading}>
          <dl data-testid="history-totals" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {shownKinds.length === 0 && <p className="col-span-full text-sm text-muted">Nothing recorded for these dates{hs.enabled ? ' yet' : ' (the history is turned off)'}.</p>}
            {shownKinds.map((k) => (
              <div key={k} className="rounded-xl bg-soft px-3 py-2">
                <dt className="text-xs text-muted">{HISTORY_LABELS[k]}</dt>
                <dd className="text-lg font-semibold">
                  {k === 'focus' ? `${result.summary.focusMinutes} min` : k === 'rest' ? `${result.summary.restMinutes} min` : totals[k]}
                </dd>
              </div>
            ))}
          </dl>

          {result.summary.days.length > 1 && result.summary.days.length <= 31 && (
            <figure className="mt-4" aria-label="Activity per day">
              <div className="flex h-24 items-end gap-1">
                {result.summary.days.map((d) => {
                  const n = Object.values(d.counts).reduce((a, b) => a + (b ?? 0), 0)
                  return (
                    <div key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${shortDay(d.day)}: ${n}`}>
                      <div className="w-full max-w-8 rounded-t bg-accent" style={{ height: `${Math.round((n / maxDay) * 72)}px`, minHeight: n ? 3 : 0 }} />
                    </div>
                  )
                })}
              </div>
              {result.summary.days.length <= 7 && (
                <div className="mt-1 flex gap-1 text-center text-[11px] text-muted">
                  {result.summary.days.map((d) => (
                    <span key={d.day} className="min-w-0 flex-1 truncate">
                      {shortDay(d.day)}
                    </span>
                  ))}
                </div>
              )}
            </figure>
          )}

          {result.entries.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium">
                <History size={14} className="mr-1 inline" aria-hidden="true" />
                Latest entries ({result.entries.length}
                {result.entries.length === 500 ? '+' : ''})
              </summary>
              <ul aria-label="History entries" className="mt-2 max-h-72 divide-y divide-line overflow-y-auto">
                {result.entries.map((e) => (
                  <li key={e.id} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
                    <span className="min-w-0">{describe(e)}</span>
                    <span className="shrink-0 text-xs text-muted">
                      {new Date(e.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} {hhmm(e.at)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <Field label="Keep entries for" htmlFor="history-retention">
          <select
            id="history-retention"
            className={inputClass}
            value={hs.retentionDays}
            onChange={(e) => void updateSettings({ history: { retentionDays: Number(e.target.value) as (typeof HISTORY_RETENTION_DAYS)[number] } })}
          >
            {HISTORY_RETENTION_DAYS.map((d) => (
              <option key={d} value={d}>
                {d === 365 ? '1 year' : `${d} days`}
              </option>
            ))}
          </select>
        </Field>
        <Button variant="ghost" onClick={() => setConfirmClear(true)}>
          <Trash2 size={16} aria-hidden="true" />
          Clear history
        </Button>
      </div>

      {confirmClear && (
        <ConfirmDialog
          title="Clear the activity history?"
          body={<p>Every entry is removed from this computer. Your pets, reminders and tasks stay as they are.</p>}
          confirmLabel="Clear history"
          danger
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false)
            void guard(async () => {
              const n = await api.historyClear()
              toast('info', n === 1 ? '1 entry removed.' : `${n} entries removed.`)
              await load()
            })
          }}
        />
      )}
    </Card>
  )
}
