// Test double for the Python worker: same JSON-lines protocol, scripted behaviours.
import { createInterface } from 'node:readline'

const send = (m) => process.stdout.write(JSON.stringify(m) + '\n')
const cancelled = new Set()
const queue = []
let busy = false
const args = process.argv.slice(2)

async function run(msg) {
  const { id, op, params } = msg
  if (op === 'echo') return send({ id, type: 'result', result: { params, args } })
  if (op === 'fail') return send({ id, type: 'error', code: 'no_subject', message: 'No pet was found.' })
  if (op === 'crash') process.exit(3)
  if (op === 'slow') {
    for (let i = 0; i < 200; i++) {
      if (cancelled.has(id)) return send({ id, type: 'error', code: 'cancelled', message: 'Processing was cancelled.' })
      send({ id, type: 'progress', progress: i / 200, stage: 'working' })
      await new Promise((r) => setTimeout(r, 20))
    }
    return send({ id, type: 'result', result: 'done' })
  }
  if (op === 'stuck') return new Promise(() => {})
}

async function pump() {
  if (busy) return
  busy = true
  while (queue.length) await run(queue.shift())
  busy = false
}

send({ type: 'ready', pid: process.pid })
createInterface({ input: process.stdin })
  .on('line', (line) => {
    const msg = JSON.parse(line)
    if (msg.op === 'cancel') cancelled.add(msg.id)
    else {
      queue.push(msg)
      void pump()
    }
  })
  .on('close', () => process.exit(0))
