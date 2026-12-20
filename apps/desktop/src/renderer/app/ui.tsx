import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

type Variant = 'primary' | 'secondary' | 'ghost'

export function Button({
  variant = 'secondary',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-55',
        variant === 'primary' && 'bg-accent text-accent-ink hover:brightness-110 enabled:active:brightness-95',
        variant === 'secondary' && 'border border-line bg-card text-ink hover:bg-soft',
        variant === 'ghost' && 'text-ink hover:bg-soft',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('rounded-2xl border border-line bg-card p-5', className)}>{children}</section>
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-4">
      <h2 className="text-base font-semibold">{children}</h2>
      {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
    </div>
  )
}

/** Small label for features that are designed but not built yet. */
export function ComingBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-warn-soft px-2.5 py-0.5 text-xs font-medium text-warn">
      {children}
    </span>
  )
}

export function StatusBadge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-0.5 text-xs font-medium text-ok">
      <span className="size-1.5 rounded-full bg-ok" aria-hidden="true" />
      {children}
    </span>
  )
}

export function Switch({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string
  description?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  const id = useId()
  return (
    <div className={cx('flex items-start justify-between gap-6 py-3', disabled && 'opacity-60')}>
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          // Off is drawn with the muted colour (border and knob) so it stays visible in both themes.
          'relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed',
          checked ? 'border-accent bg-accent' : 'border-muted bg-soft',
        )}
      >
        <span
          className={cx(
            'absolute top-[1px] left-[1px] size-5 rounded-full shadow transition-transform',
            checked ? 'translate-x-5 bg-card' : 'bg-muted',
          )}
        />
      </button>
    </div>
  )
}

/** Range input that updates live but only reports changes a few times per second. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  disabled,
  onCommit,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  disabled?: boolean
  onCommit: (v: number) => void
}) {
  const id = useId()
  const [local, setLocal] = useState(value)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragging = useRef(false)
  useEffect(() => {
    if (!dragging.current) setLocal(value)
  }, [value])
  const change = (v: number): void => {
    setLocal(v)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => onCommit(v), 60)
  }
  return (
    <div className={cx('py-3', disabled && 'opacity-60')}>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-sm tabular-nums text-muted">{format(local)}</span>
      </div>
      <input
        id={id}
        type="range"
        className="mt-2 w-full"
        min={min}
        max={max}
        step={step}
        value={local}
        disabled={disabled}
        onPointerDown={() => (dragging.current = true)}
        onPointerUp={() => (dragging.current = false)}
        onChange={(e) => change(Number(e.target.value))}
      />
    </div>
  )
}

/** Transparent pet image on a checkerboard, so the cut-out edges are visible. */
export function PetPreview({ url, name, className, backdrop = 'checker' }: { url: string | null; name: string; className?: string; backdrop?: Backdrop }) {
  return (
    <div className={cx(backdropClass(backdrop), 'flex items-end justify-center overflow-hidden rounded-xl', className)}>
      {url ? (
        <img src={url} alt={`${name}, background removed`} className="max-h-full max-w-full object-contain" draggable={false} />
      ) : (
        <span className="m-auto text-xs text-muted">Not ready yet</span>
      )}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="whitespace-nowrap rounded-md border border-line bg-soft px-1.5 py-0.5 font-sans text-xs font-medium">{children}</kbd>
}

export function Badge({ children, tone = 'neutral', title }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warn' | 'accent'; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        tone === 'neutral' && 'bg-soft text-muted',
        tone === 'ok' && 'bg-ok-soft text-ok',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'accent' && 'bg-accent text-accent-ink',
      )}
    >
      {children}
    </span>
  )
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 w-full overflow-hidden rounded-full bg-soft">
      <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  )
}

export const inputClass =
  'w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none'

/** A row of mutually exclusive choices (radio group look). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = 'md',
}: {
  value: T
  options: { value: T; label: string; hint?: string }[]
  onChange: (v: T) => void
  label: string
  size?: 'sm' | 'md'
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-soft p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-lg font-medium transition-colors',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === o.value ? 'bg-card text-ink shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

const openModals: object[] = []

/** Accessible modal dialog. Escape closes it unless `busy`. */
export function Modal({
  title,
  onClose,
  children,
  wide,
  busy,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  busy?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const isBusy = useRef(busy)
  isBusy.current = busy
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const token = {}
    openModals.push(token)
    ref.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      // Only the top-most dialog closes on Escape.
      if (e.key === 'Escape' && openModals.at(-1) === token && !isBusy.current) {
        e.stopPropagation()
        close.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      openModals.splice(openModals.indexOf(token), 1)
      prev?.focus?.()
    }
  }, [])
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cx('flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-xl outline-none', wide ? 'max-w-6xl' : 'max-w-lg')}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-soft hover:text-ink disabled:opacity-40">
            <span aria-hidden="true" className="text-lg leading-none">×</span>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-5">{children}</div>
      </div>
    </div>
  )
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
  danger,
}: {
  title: string
  body: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  danger?: boolean
}) {
  return (
    <Modal title={title} onClose={onCancel}>
      <div className="space-y-3 text-sm">{body}</div>
      <div className="mt-6 flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" className={danger ? 'bg-warn' : undefined} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}

export type Backdrop = 'checker' | 'light' | 'dark'

export const BACKDROPS: { value: Backdrop; label: string }[] = [
  { value: 'checker', label: 'Transparent' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

export function backdropClass(b: Backdrop): string {
  return b === 'checker' ? 'checker' : b === 'light' ? 'bg-[#f7f3ee]' : 'bg-[#26221f]'
}
