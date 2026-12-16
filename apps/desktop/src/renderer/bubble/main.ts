import type { Bubble, BubbleAction } from '@mypet/shared-types'

const host = window.bubbleHost
const box = document.getElementById('bubble') as HTMLDivElement
const who = document.getElementById('who') as HTMLParagraphElement
const title = document.getElementById('title') as HTMLHeadingElement
const text = document.getElementById('text') as HTMLParagraphElement
const actions = document.getElementById('actions') as HTMLDivElement
const close = document.getElementById('close') as HTMLButtonElement

const LABELS: Record<BubbleAction, string> = {
  done: 'Done',
  snooze: 'Snooze',
  dismiss: 'Dismiss',
  'start-break': 'Start break',
  'start-focus': 'Start focus',
}

let current: Bubble | null = null

function act(action: BubbleAction): void {
  if (!current) return
  host.act(current.id, action)
}

function fit(): void {
  host.resize(Math.ceil(document.documentElement.getBoundingClientRect().height))
}

/** A soft two-note chime, made here with Web Audio (no recording is used). */
function chime(): void {
  try {
    const ctx = new AudioContext()
    const t = ctx.currentTime
    for (const [i, f] of [880, 1320].entries()) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = f
      gain.gain.setValueAtTime(0, t + i * 0.12)
      gain.gain.linearRampToValueAtTime(0.12, t + i * 0.12 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.6)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t + i * 0.12)
      osc.stop(t + i * 0.12 + 0.65)
    }
    setTimeout(() => void ctx.close(), 1200)
    document.body.dataset.chimed = String(Number(document.body.dataset.chimed ?? '0') + 1)
  } catch {
    // No audio device: stay silent.
  }
}

function show(b: Bubble | null): void {
  if (b && b.chime && b.id !== current?.id) chime()
  current = b
  box.hidden = !b
  document.body.dataset.bubble = b?.id ?? ''
  if (!b) return
  box.dataset.missed = String(b.missed)
  box.dataset.source = b.source.type
  who.textContent = b.petName ? `${b.petName} says` : ''
  title.textContent = b.title
  text.textContent = b.text
  actions.replaceChildren(
    ...b.actions
      .filter((a) => a !== 'dismiss' || b.actions.length === 1)
      .map((a, i) => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.textContent = LABELS[a]
        if (i === 0) btn.className = 'primary'
        btn.addEventListener('click', () => act(a))
        return btn
      }),
  )
  requestAnimationFrame(fit)
}

close.addEventListener('click', () => act('dismiss'))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') act('dismiss')
})
host.onShow(show)
new ResizeObserver(fit).observe(box)
host.ready()
