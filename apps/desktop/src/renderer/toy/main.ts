/**
 * A toy on the desktop, drawn here with plain canvas shapes (no images). The page has no bridge to
 * the app at all: the main process moves its window, and the page works out which way it's moving
 * from the window's own position to spin the ball or turn the mouse and butterfly.
 */
type Kind = 'laser' | 'ball' | 'feather' | 'mouse' | 'butterfly'
const KINDS: readonly Kind[] = ['laser', 'ball', 'feather', 'mouse', 'butterfly']
const kind: Kind = (KINDS as readonly string[]).includes(location.hash.slice(1)) ? (location.hash.slice(1) as Kind) : 'ball'
document.body.dataset.kind = kind

const canvas = document.getElementById('toy') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!
let size = 0
function resize(): void {
  const dpr = window.devicePixelRatio || 1
  size = Math.min(window.innerWidth, window.innerHeight)
  canvas.width = Math.round(window.innerWidth * dpr)
  canvas.height = Math.round(window.innerHeight * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}
window.addEventListener('resize', resize)
resize()

let lastX = window.screenX
let lastT = performance.now()
let vx = 0
let angle = 0
let facing = 1

function laser(t: number): void {
  const c = size / 2
  const pulse = 0.85 + Math.sin(t / 90) * 0.15
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c)
  glow.addColorStop(0, 'rgba(255, 60, 40, 0.95)')
  glow.addColorStop(0.25 * pulse, 'rgba(255, 40, 30, 0.75)')
  glow.addColorStop(0.6, 'rgba(255, 30, 20, 0.18)')
  glow.addColorStop(1, 'rgba(255, 30, 20, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(c, c, c, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 245, 240, 0.95)'
  ctx.beginPath()
  ctx.arc(c, c, c * 0.22, 0, Math.PI * 2)
  ctx.fill()
}

function ball(): void {
  const c = size / 2
  const r = c * 0.86
  ctx.save()
  ctx.translate(c, c)
  // Shadow on the floor.
  ctx.fillStyle = 'rgba(60, 40, 20, 0.22)'
  ctx.beginPath()
  ctx.ellipse(0, r * 0.98, r * 0.8, r * 0.14, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.rotate(angle)
  ctx.fillStyle = '#d94f3d'
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  // Two cream stripes show it rolling.
  ctx.strokeStyle = '#f6ead2'
  ctx.lineWidth = r * 0.22
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.62, -0.9, 0.9)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, 0, r * 0.62, Math.PI - 0.9, Math.PI + 0.9)
  ctx.stroke()
  ctx.restore()
  const shine = ctx.createRadialGradient(c - r * 0.35, c - r * 0.4, 0, c - r * 0.35, c - r * 0.4, r * 0.7)
  shine.addColorStop(0, 'rgba(255,255,255,0.45)')
  shine.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = shine
  ctx.beginPath()
  ctx.arc(c, c, r, 0, Math.PI * 2)
  ctx.fill()
}

function feather(t: number): void {
  const w = size
  ctx.save()
  ctx.translate(w / 2, w * 0.08)
  ctx.rotate(Math.sin(t / 380) * 0.25)
  // The wand's string.
  ctx.strokeStyle = 'rgba(90, 64, 40, 0.8)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, w * 0.32)
  ctx.stroke()
  // The feather: a curved vane with a quill.
  ctx.translate(0, w * 0.32)
  ctx.rotate(Math.sin(t / 170) * 0.18)
  const len = w * 0.56
  const grad = ctx.createLinearGradient(0, 0, 0, len)
  grad.addColorStop(0, '#8fb8c9')
  grad.addColorStop(1, '#2f6e8a')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.bezierCurveTo(len * 0.38, len * 0.2, len * 0.3, len * 0.75, 0, len)
  ctx.bezierCurveTo(-len * 0.3, len * 0.75, -len * 0.38, len * 0.2, 0, 0)
  ctx.fill()
  ctx.strokeStyle = '#f2e6cf'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, len)
  ctx.stroke()
  ctx.restore()
}

function mouse(t: number): void {
  const w = size
  const moving = Math.abs(vx) > 20
  ctx.save()
  ctx.translate(w / 2, w * 0.62)
  ctx.scale(facing, 1)
  // Shadow.
  ctx.fillStyle = 'rgba(60, 40, 20, 0.2)'
  ctx.beginPath()
  ctx.ellipse(0, w * 0.17, w * 0.34, w * 0.05, 0, 0, Math.PI * 2)
  ctx.fill()
  // Tail.
  ctx.strokeStyle = '#8a6f5a'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-w * 0.3, w * 0.06)
  ctx.quadraticCurveTo(-w * 0.48, -w * 0.05 + (moving ? Math.sin(t / 60) * 4 : 0), -w * 0.46, -w * 0.2)
  ctx.stroke()
  // Body (a grey felt toy mouse) and ear.
  ctx.fillStyle = '#9d948a'
  ctx.beginPath()
  ctx.moveTo(w * 0.34, w * 0.06)
  ctx.quadraticCurveTo(w * 0.1, -w * 0.26, -w * 0.32, w * 0.12)
  ctx.lineTo(w * 0.34, w * 0.12)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#d9a8a0'
  ctx.beginPath()
  ctx.arc(w * 0.12, -w * 0.08, w * 0.08, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#3a2a20'
  ctx.beginPath()
  ctx.arc(w * 0.24, -w * 0.01, w * 0.025, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function butterfly(t: number): void {
  const w = size
  const flap = Math.abs(Math.sin(t / 70))
  ctx.save()
  ctx.translate(w / 2, w / 2)
  ctx.scale(facing, 1)
  ctx.rotate(-0.2)
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side * (0.25 + flap * 0.75), 1)
    ctx.fillStyle = '#e59a3c'
    ctx.beginPath()
    ctx.ellipse(w * 0.2, -w * 0.12, w * 0.2, w * 0.15, -0.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#c4672a'
    ctx.beginPath()
    ctx.ellipse(w * 0.15, w * 0.12, w * 0.13, w * 0.1, 0.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff3dc'
    ctx.beginPath()
    ctx.arc(w * 0.27, -w * 0.15, w * 0.035, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  ctx.fillStyle = '#3d2b1f'
  ctx.beginPath()
  ctx.ellipse(0, 0, w * 0.035, w * 0.2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function frame(t: number): void {
  const dt = Math.max(1, t - lastT)
  const x = window.screenX
  const seen = ((x - lastX) / dt) * 1000
  vx = vx * 0.7 + seen * 0.3
  if (Math.abs(vx) > 15) facing = vx > 0 ? 1 : -1
  angle += (((x - lastX) / Math.max(1, size * 0.43)) % (Math.PI * 2))
  lastX = x
  lastT = t
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
  if (kind === 'laser') laser(t)
  else if (kind === 'ball') ball()
  else if (kind === 'feather') feather(t)
  else if (kind === 'mouse') mouse(t)
  else butterfly(t)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
