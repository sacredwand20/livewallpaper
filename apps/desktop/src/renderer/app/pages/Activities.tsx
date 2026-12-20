import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, Check, Pause, Play, Plus, SkipForward, Square, Trash2 } from 'lucide-react'
import {
  REMINDER_DEFAULT_TEXT,
  REMINDER_KINDS,
  REMINDER_KIND_LABELS,
  type ActivitiesStatus,
  type Bubble,
  type BubbleAction,
  type PomodoroState,
  type Reminder,
  type ReminderKind,
  type ReminderSchedule,
  type ReminderSettings,
  type TaskItem,
} from '@mypet/shared-types'
import { useApp } from '../state'
import { Badge, Button, Card, ConfirmDialog, Field, Modal, SectionTitle, Segmented, Switch, cx, inputClass } from '../ui'
import { PageHeader } from './Home'
import { HistoryCard } from '../components/HistoryCard'

const api = window.mypet

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

const ACTION_LABELS: Record<BubbleAction, string> = {
  done: 'Done',
  snooze: 'Snooze',
  dismiss: 'Dismiss',
  'start-break': 'Start break',
  'start-focus': 'Start focus',
}

const PHASE_LABELS: Record<PomodoroState['phase'], string> = {
  idle: 'Not running',
  focus: 'Focus',
  'short-break': 'Short break',
  'long-break': 'Long break',
}

function describeSchedule(s: ReminderSchedule): string {
  if (s.type === 'interval') {
    const h = Math.floor(s.minutes / 60)
    const m = s.minutes % 60
    const every = h && m ? `${h} h ${m} min` : h ? (h === 1 ? 'hour' : `${h} hours`) : `${m} minutes`
    return `Every ${every} at the computer`
  }
  const days = s.days.length === 7 ? 'every day' : s.days.join() === '1,2,3,4,5' ? 'on weekdays' : `on ${s.days.map((d) => DAY_NAMES[d]).join(', ')}`
  return `At ${s.time}, ${days}`
}

function formatDue(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return sameDay ? `Today ${time}` : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`
}

/** "2026-12-16T14:30" for a datetime-local input, in local time. */
function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function ActivitiesPage() {
  const { guard, settings, updateSettings } = useApp()
  const [status, setStatus] = useState<ActivitiesStatus | null>(null)

  useEffect(() => {
    void guard(async () => setStatus(await api.activitiesStatus()))
    return api.onActivitiesChanged(setStatus)
  }, [guard])

  if (!status || !settings) return <p className="text-sm text-muted">Loading…</p>
  const rs = settings.reminders
  const setRs = (patch: Partial<ReminderSettings>): void => void updateSettings({ reminders: patch })

  return (
    <>
      <PageHeader title="Activities" subtitle="A focus timer, reminders and tasks. Your pet tells you when it's time, in a speech bubble." />
      <div className="space-y-5">
        {!rs.enabled && (
          <Card className="border-warn bg-warn-soft">
            <p className="text-sm">Messages are turned off, so reminders and the focus timer stay quiet.</p>
            <Button className="mt-3" onClick={() => setRs({ enabled: true })}>
              Turn messages on
            </Button>
          </Card>
        )}
        <FocusCard status={status} settings={rs} onStatus={setStatus} />
        <MessagesCard status={status} />
        <RemindersCard reminders={status.reminders} />
        <TasksCard tasks={status.tasks} />
        <HistoryCard />
        <Card>
          <SectionTitle hint="How and when your pet tells you things.">Message settings</SectionTitle>
          <Switch label="Reminders and timer messages" checked={rs.enabled} onChange={(v) => setRs({ enabled: v })} />
          <Switch
            label="Show messages in a speech bubble by my pet"
            description="Next to a pet on your desktop. The bubble never takes the keyboard away from what you're doing."
            checked={rs.bubbles}
            onChange={(v) => setRs({ bubbles: v })}
          />
          <Switch
            label="Use a Windows notification when no pet is on the desktop"
            checked={rs.systemNotifications}
            onChange={(v) => setRs({ systemNotifications: v })}
          />
          <Switch
            label="Hold break, water and stretch reminders during focus sessions and quiet hours"
            description="They're shown when the session or the quiet hours end. Your own reminders and tasks still come on time."
            checked={rs.holdWhenFocused}
            onChange={(v) => setRs({ holdWhenFocused: v })}
          />
          <Switch
            label="Tell me what I missed while MyPet wasn't running"
            description="Reminders from the last 12 hours and overdue tasks, once."
            checked={rs.showMissed}
            onChange={(v) => setRs({ showMissed: v })}
          />
          <div className="grid gap-4 pt-3 sm:grid-cols-3">
            <NumberField label="Snooze for (minutes)" value={rs.snoozeMinutes} min={1} max={120} onCommit={(v) => setRs({ snoozeMinutes: v })} />
          </div>
        </Card>
      </div>
    </>
  )
}

function NumberField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const id = `num-${label.replace(/\W+/g, '-').toLowerCase()}`
  const commit = (): void => {
    const n = Math.round(Number(text))
    if (Number.isFinite(n) && n >= min && n <= max) {
      if (n !== value) onCommit(n)
    } else setText(String(value))
  }
  return (
    <Field label={label} htmlFor={id}>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={inputClass}
      />
    </Field>
  )
}

// ---- focus timer ------------------------------------------------------------------------------

function FocusCard({ status, settings, onStatus }: { status: ActivitiesStatus; settings: ReminderSettings; onStatus: (s: ActivitiesStatus) => void }) {
  const { guard, updateSettings } = useApp()
  const now = useNow(500)
  const p = status.pomodoro
  const left = p.endsAt ? Math.max(0, Date.parse(p.endsAt) - now) : (p.pausedMs ?? 0)
  const mm = Math.floor(left / 60_000)
  const ss = Math.floor((left % 60_000) / 1000)
  const running = p.phase !== 'idle'
  const paused = running && p.endsAt === null
  const run = (action: Parameters<typeof api.pomodoro>[0]): void => {
    void guard(async () => onStatus(await api.pomodoro(action)))
  }
  const set = (patch: Partial<ReminderSettings>): void => void updateSettings({ reminders: patch })

  return (
    <Card>
      <SectionTitle hint="Work in focused sessions with short breaks. During a session, pets stay calm and break reminders wait.">Focus timer</SectionTitle>
      <div className="flex flex-wrap items-center gap-6">
        <div>
          <p className="text-sm text-muted" data-testid="pomodoro-phase">
            {PHASE_LABELS[p.phase]}
            {paused ? ' (paused)' : ''}
          </p>
          <p className="font-mono text-4xl font-semibold tabular-nums" aria-live="off" data-testid="pomodoro-time">
            {running ? `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${String(settings.focusMinutes).padStart(2, '0')}:00`}
          </p>
          <p className="mt-1 text-xs text-muted">
            Sessions today: {p.doneToday}
            {p.round > 0 ? ` · ${p.round} of ${settings.longBreakEvery} before a long break` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!running && (
            <>
              <Button variant="primary" onClick={() => run('start-focus')}>
                <Play size={16} aria-hidden="true" />
                Start focus
              </Button>
              <Button onClick={() => run('start-break')}>Start a break</Button>
            </>
          )}
          {running && !paused && (
            <Button onClick={() => run('pause')}>
              <Pause size={16} aria-hidden="true" />
              Pause
            </Button>
          )}
          {paused && (
            <Button variant="primary" onClick={() => run('resume')}>
              <Play size={16} aria-hidden="true" />
              Resume
            </Button>
          )}
          {running && (
            <>
              <Button onClick={() => run('skip')}>
                <SkipForward size={16} aria-hidden="true" />
                {p.phase === 'focus' ? 'Finish now' : 'End break'}
              </Button>
              <Button variant="ghost" onClick={() => run('stop')}>
                <Square size={16} aria-hidden="true" />
                Stop
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="mt-4 border-t border-line pt-1">
        <Switch
          label="Focus mode"
          description={
            p.phase === 'focus'
              ? 'On while the focus session runs.'
              : 'Keep pets calm and hold break reminders until you turn it off, without a timer.'
          }
          checked={status.focus}
          disabled={p.phase === 'focus'}
          onChange={(v) => void guard(async () => onStatus(await api.setFocus(v)))}
        />
        <Switch label="Start the next break or session by itself" checked={settings.autoContinue} onChange={(v) => set({ autoContinue: v })} />
        <div className="grid gap-4 pt-2 sm:grid-cols-4">
          <NumberField label="Focus (minutes)" value={settings.focusMinutes} min={5} max={120} onCommit={(v) => set({ focusMinutes: v })} />
          <NumberField label="Short break" value={settings.shortBreakMinutes} min={1} max={60} onCommit={(v) => set({ shortBreakMinutes: v })} />
          <NumberField label="Long break" value={settings.longBreakMinutes} min={5} max={60} onCommit={(v) => set({ longBreakMinutes: v })} />
          <NumberField label="Long break after" value={settings.longBreakEvery} min={2} max={8} onCommit={(v) => set({ longBreakEvery: v })} />
        </div>
      </div>
    </Card>
  )
}

// ---- messages ---------------------------------------------------------------------------------

function BubbleRow({ b, outcome }: { b: Bubble; outcome?: string }) {
  const { guard } = useApp()
  const time = new Date(b.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {b.title}
          {b.petName && <span className="font-normal text-muted"> · {b.petName}</span>}
        </p>
        <p className="text-sm text-muted">{b.text}</p>
      </div>
      <span className="text-xs text-muted">{time}</span>
      {outcome ? (
        <Badge>{outcome === 'shown' ? 'Shown' : ACTION_LABELS[outcome as BubbleAction]}</Badge>
      ) : (
        <div className="flex gap-1.5">
          {b.actions.map((a) => (
            <Button key={a} variant={a === b.actions[0] ? 'primary' : 'secondary'} className="px-3 py-1.5" onClick={() => void guard(() => api.bubbleAct(b.id, a))}>
              {ACTION_LABELS[a]}
            </Button>
          ))}
        </div>
      )}
    </li>
  )
}

function MessagesCard({ status }: { status: ActivitiesStatus }) {
  const { guard } = useApp()
  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <SectionTitle hint="What your pet is waiting to tell you. Answer here or in the bubble on your desktop.">Messages</SectionTitle>
        <Button className="shrink-0" onClick={() => void guard(() => api.testBubble())}>
          <Bell size={16} aria-hidden="true" />
          Show a test message
        </Button>
      </div>
      {status.bubbles.length ? (
        <ul aria-label="Waiting messages" className="divide-y divide-line">
          {status.bubbles.map((b) => (
            <BubbleRow key={b.id} b={b} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Nothing waiting.</p>
      )}
      {status.recent.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Earlier today ({status.recent.length})</summary>
          <ul aria-label="Earlier messages" className="divide-y divide-line">
            {status.recent.map(({ bubble, outcome }) => (
              <BubbleRow key={bubble.id} b={bubble} outcome={outcome} />
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">Kept until MyPet closes, for 24 hours at most.</p>
        </details>
      )}
    </Card>
  )
}

// ---- reminders --------------------------------------------------------------------------------

function RemindersCard({ reminders }: { reminders: Reminder[] }) {
  const { guard, pets } = useApp()
  const [editing, setEditing] = useState<Reminder | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Reminder | null>(null)
  const petName = (id: string | null): string | null => (id ? (pets.find((p) => p.id === id)?.name ?? null) : null)

  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <SectionTitle hint="Repeating reminders count only the time you're at the computer.">Reminders</SectionTitle>
        <Button className="shrink-0" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden="true" />
          Add reminder
        </Button>
      </div>
      <ul aria-label="Reminders" className="divide-y divide-line">
        {reminders.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-1">
            <div className="min-w-0 flex-1">
              <Switch
                label={r.kind === 'custom' ? r.text : REMINDER_KIND_LABELS[r.kind]}
                description={
                  <>
                    {describeSchedule(r.schedule)}
                    {petName(r.petId) ? ` · said by ${petName(r.petId)}` : ''}
                    {r.snoozedUntil ? ` · snoozed until ${formatDue(r.snoozedUntil)}` : ''}
                  </>
                }
                checked={r.enabled}
                onChange={(v) => void guard(() => api.updateReminder(r.id, { enabled: v }))}
              />
            </div>
            <Button variant="ghost" className="px-3 py-1.5" onClick={() => setEditing(r)} aria-label={`Edit ${r.kind === 'custom' ? r.text : REMINDER_KIND_LABELS[r.kind]}`}>
              Edit
            </Button>
            <Button variant="ghost" className="px-2 py-1.5" onClick={() => setDeleting(r)} aria-label={`Delete ${r.kind === 'custom' ? r.text : REMINDER_KIND_LABELS[r.kind]}`}>
              <Trash2 size={16} aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {!reminders.length && <p className="text-sm text-muted">No reminders yet.</p>}
      {editing && <ReminderEditor reminder={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          title="Delete this reminder?"
          confirmLabel="Delete reminder"
          danger
          body={<p>{deleting.kind === 'custom' ? deleting.text : REMINDER_KIND_LABELS[deleting.kind]}</p>}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const r = deleting
            setDeleting(null)
            void guard(() => api.deleteReminder(r.id))
          }}
        />
      )}
    </Card>
  )
}

function ReminderEditor({ reminder, onClose }: { reminder: Reminder | null; onClose: () => void }) {
  const { guard, pets, toast } = useApp()
  const [kind, setKind] = useState<ReminderKind>(reminder?.kind ?? 'custom')
  const [text, setText] = useState(reminder?.text ?? '')
  const [type, setType] = useState<ReminderSchedule['type']>(reminder?.schedule.type ?? 'daily')
  const [minutes, setMinutes] = useState(reminder?.schedule.type === 'interval' ? reminder.schedule.minutes : 60)
  const [time, setTime] = useState(reminder?.schedule.type === 'daily' ? reminder.schedule.time : '09:00')
  const [days, setDays] = useState<number[]>(reminder?.schedule.type === 'daily' ? reminder.schedule.days : ALL_DAYS)
  const [petId, setPetId] = useState<string | null>(reminder?.petId ?? null)
  const [busy, setBusy] = useState(false)
  const ownPets = useMemo(() => pets.filter((p) => p.isActive || p.id === petId), [pets, petId])

  const effectiveText = text.trim() || (kind === 'custom' ? '' : REMINDER_DEFAULT_TEXT[kind])
  const valid = effectiveText.length > 0 && (type === 'daily' ? days.length > 0 : minutes >= 5 && minutes <= 480)
  const schedule: ReminderSchedule = type === 'interval' ? { type, minutes } : { type, time, days: [...days].sort() }

  const save = async (): Promise<void> => {
    setBusy(true)
    const ok = await guard(async () => {
      if (reminder) await api.updateReminder(reminder.id, { text: effectiveText, schedule, petId })
      else await api.createReminder({ kind, text: effectiveText, schedule, petId })
      return true
    })
    setBusy(false)
    if (ok) {
      toast('info', reminder ? 'Reminder saved.' : 'Reminder added.')
      onClose()
    }
  }

  return (
    <Modal title={reminder ? 'Edit reminder' : 'Add a reminder'} onClose={onClose} busy={busy}>
      <div className="space-y-4">
        {!reminder && (
          <Field label="Kind">
            <Segmented
              label="Kind of reminder"
              value={kind}
              options={REMINDER_KINDS.map((k) => ({ value: k, label: REMINDER_KIND_LABELS[k] }))}
              onChange={(k) => {
                setKind(k)
                if (k === 'bedtime') setType('daily')
                if (k === 'break' || k === 'water' || k === 'stretch') setType('interval')
              }}
              size="sm"
            />
          </Field>
        )}
        <Field label="What your pet says" htmlFor="reminder-text" hint={kind !== 'custom' ? 'Leave empty for the usual words.' : undefined}>
          <input
            id="reminder-text"
            className={inputClass}
            maxLength={200}
            value={text}
            placeholder={kind === 'custom' ? 'e.g. Take my medicine' : REMINDER_DEFAULT_TEXT[kind]}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field label="When">
          <Segmented
            label="When"
            value={type}
            options={[
              { value: 'interval', label: 'Every few minutes' },
              { value: 'daily', label: 'At a time of day' },
            ]}
            onChange={setType}
            size="sm"
          />
        </Field>
        {type === 'interval' ? (
          <Field label="Every (minutes at the computer)" htmlFor="reminder-minutes" hint="5 to 480 minutes.">
            <input
              id="reminder-minutes"
              type="number"
              min={5}
              max={480}
              className={inputClass}
              value={minutes}
              onChange={(e) => setMinutes(Math.round(Number(e.target.value)))}
            />
          </Field>
        ) : (
          <>
            <Field label="Time" htmlFor="reminder-time">
              <input id="reminder-time" type="time" className={inputClass} value={time} onChange={(e) => e.target.value && setTime(e.target.value)} />
            </Field>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Days</legend>
              <div className="flex flex-wrap gap-1.5">
                {DAY_NAMES.map((name, d) => {
                  const on = days.includes(d)
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])}
                      className={cx('rounded-lg border px-3 py-1.5 text-sm', on ? 'border-accent bg-accent text-accent-ink' : 'border-line text-muted')}
                    >
                      {name}
                    </button>
                  )
                })}
              </div>
            </fieldset>
          </>
        )}
        <Field label="Said by" htmlFor="reminder-pet" hint="If that pet isn't on the desktop, another pet says it.">
          <select id="reminder-pet" className={inputClass} value={petId ?? ''} onChange={(e) => setPetId(e.target.value || null)}>
            <option value="">Whichever pet is on the desktop</option>
            {ownPets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!valid || busy} onClick={() => void save()}>
            {reminder ? 'Save' : 'Add reminder'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// ---- tasks ------------------------------------------------------------------------------------

function TasksCard({ tasks }: { tasks: TaskItem[] }) {
  const { guard } = useApp()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const now = useNow(30_000)
  const open = tasks.filter((t) => !t.done)
  const done = tasks.filter((t) => t.done)

  const add = useCallback(async () => {
    const t = title.trim()
    if (!t) return
    const ok = await guard(async () => {
      await api.createTask({ title: t, dueAt: due ? new Date(due).toISOString() : null })
      return true
    })
    if (ok) {
      setTitle('')
      setDue('')
    }
  }, [title, due, guard])

  const row = (t: TaskItem) => {
    const overdue = !t.done && t.dueAt !== null && Date.parse(t.dueAt) < now
    return (
      <li key={t.id} className="flex flex-wrap items-center gap-3 py-2">
        <input
          type="checkbox"
          checked={t.done}
          aria-label={`${t.title}: done`}
          className="size-4 accent-[var(--color-accent)]"
          onChange={(e) => void guard(() => api.updateTask(t.id, { done: e.target.checked }))}
        />
        <span className={cx('min-w-0 flex-1 text-sm', t.done && 'text-muted line-through')}>{t.title}</span>
        {t.dueAt && !t.done && <Badge tone={overdue ? 'warn' : 'neutral'}>{overdue ? `Overdue · ${formatDue(t.dueAt)}` : formatDue(t.dueAt)}</Badge>}
        {!t.done && (
          <input
            type="datetime-local"
            aria-label={`${t.title}: due`}
            className="rounded-lg border border-line bg-card px-2 py-1 text-xs"
            value={toLocalInput(t.dueAt)}
            onChange={(e) => void guard(() => api.updateTask(t.id, { dueAt: e.target.value ? new Date(e.target.value).toISOString() : null }))}
          />
        )}
        <Button variant="ghost" className="px-2 py-1.5" aria-label={`Delete ${t.title}`} onClick={() => void guard(() => api.deleteTask(t.id))}>
          <Trash2 size={16} aria-hidden="true" />
        </Button>
      </li>
    )
  }

  return (
    <Card>
      <SectionTitle hint="Give a task a due time and your pet reminds you then.">Tasks</SectionTitle>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <div className="min-w-56 flex-1">
          <Field label="New task" htmlFor="task-title">
            <input id="task-title" className={inputClass} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Call the vet" />
          </Field>
        </div>
        <Field label="Due (optional)" htmlFor="task-due">
          <input id="task-due" type="datetime-local" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" disabled={!title.trim()}>
          <Plus size={16} aria-hidden="true" />
          Add task
        </Button>
      </form>
      <ul aria-label="Tasks" className="mt-3 divide-y divide-line">
        {open.map(row)}
      </ul>
      {!open.length && <p className="mt-3 text-sm text-muted">Nothing to do. Nice.</p>}
      {done.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">
            <Check size={14} className="mr-1 inline" aria-hidden="true" />
            Finished ({done.length})
          </summary>
          <ul aria-label="Finished tasks" className="divide-y divide-line">
            {done.map(row)}
          </ul>
          <Button variant="ghost" className="mt-2" onClick={() => void guard(() => api.clearDoneTasks())}>
            Clear finished tasks
          </Button>
        </details>
      )}
    </Card>
  )
}
