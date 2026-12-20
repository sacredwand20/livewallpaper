import { appendFileSync, existsSync, renameSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

type Level = 'info' | 'warn' | 'error'

/**
 * Small local log file for troubleshooting. Nothing is ever sent anywhere. Rotates at
 * `maxBytes`, keeping `keep` old files.
 */
export class Logger {
  private readonly file: string

  constructor(
    dir: string,
    private readonly echo = false,
    private readonly maxBytes = 1_000_000,
    private readonly keep = 3,
  ) {
    this.file = join(dir, 'main.log')
  }

  info(message: string, meta?: unknown): void {
    this.write('info', message, meta)
  }
  warn(message: string, meta?: unknown): void {
    this.write('warn', message, meta)
  }
  error(message: string, meta?: unknown): void {
    this.write('error', message, meta)
  }

  private write(level: Level, message: string, meta: unknown): void {
    const line = redactHome(`${new Date().toISOString()} [${level}] ${message}${meta === undefined ? '' : ' ' + describe(meta)}\n`)
    if (this.echo) (level === 'error' ? console.error : console.log)(line.trimEnd())
    try {
      this.rotate()
      appendFileSync(this.file, line, 'utf8')
    } catch {
      // Logging must never break the app.
    }
  }

  private rotate(): void {
    if (!existsSync(this.file) || statSync(this.file).size < this.maxBytes) return
    rmSync(`${this.file}.${this.keep}`, { force: true })
    for (let i = this.keep - 1; i >= 1; i--) {
      if (existsSync(`${this.file}.${i}`)) renameSync(`${this.file}.${i}`, `${this.file}.${i + 1}`)
    }
    renameSync(this.file, `${this.file}.1`)
  }
}

function describe(meta: unknown): string {
  if (meta instanceof Error) return `${meta.name}: ${meta.message}${meta.stack ? '\n' + meta.stack : ''}`
  try {
    return JSON.stringify(meta)
  } catch {
    return String(meta)
  }
}

/**
 * Replace the user's home folder (which contains their account name) with "~", including the
 * JSON-escaped form of Windows paths, so logs can be shared without personal details.
 */
export function redactHome(text: string, home = homedir()): string {
  if (!home || home.length < 3) return text
  const forms = new Set([home, JSON.stringify(home).slice(1, -1)])
  let out = text
  for (const f of forms) out = out.split(f).join('~')
  return out
}
