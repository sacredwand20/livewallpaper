import type { AppUsage, Settings } from '@mypet/shared-types'

/**
 * A plain-text report to help with a problem. It is built on this computer, shown to the user in full,
 * and only saved where they choose: nothing is sent anywhere. It holds versions, hardware, counts and
 * settings, and the end of the app's log with file paths removed. It never holds pet names, photos,
 * chats, memory notes, API keys or file names.
 */
export interface DiagnosticsInput {
  generatedAt: string
  app: { name: string; version: string; commit: string; packaged: boolean; electron: string; chrome: string; node: string }
  system: { platform: string; release: string; arch: string; cpu: string; cores: number; ramGB: number; gpus: string[]; displays: { width: number; height: number; scale: number }[] }
  library: { schemaVersion: number; userPets: number; petsOnDesktop: number; photos: number; videos: number; sounds: number; animations: number; approvedAnimations: number }
  features: { worker: string; desktopHelper: boolean; secureStorage: boolean }
  settings: Settings
  usage: AppUsage | null
  log: string
}

const LOG_LINES = 300
const LOG_BYTES = 100_000

/** Remove anything that looks like a file path from log text (the logger already replaces the home folder with ~). */
export function redactPaths(text: string): string {
  return (
    text
      // Windows paths (C:\..., \\server\share\...).
      .replace(/(?:[A-Za-z]:|\\\\[^\s"\\]+)\\[^\s"]*/g, '<path>')
      // Home-relative paths.
      .replace(/~[\\/][^\s"]*/g, '<path>')
      // Absolute POSIX paths, but not the path part of URLs (http://..., mypet-asset://...).
      .replace(/(?<![\w:/.])\/(?:[^\s"/]+\/)+[^\s"]*/g, '<path>')
      // JSON values that still contain a path separator.
      .replace(/"[^"\n]*[\\/][^"\n]*"/g, (m) => (/^"(https?|mypet-asset):\/\//.test(m) ? m : '"<path>"'))
  )
}

export function tailLog(text: string): string {
  const lines = text.split('\n')
  let tail = lines.slice(-LOG_LINES - 1).join('\n')
  if (tail.length > LOG_BYTES) tail = tail.slice(-LOG_BYTES)
  return redactPaths(tail)
}

/** Settings worth seeing in a report; agreement times become yes/no. */
function settingsForReport(s: Settings): unknown {
  return {
    ...s,
    companion: {
      ...s.companion,
      consent: { anthropic: s.companion.consent.anthropic ? 'agreed' : 'no', openai: s.companion.consent.openai ? 'agreed' : 'no' },
    },
  }
}

export function buildReport(d: DiagnosticsInput): string {
  const line = (k: string, v: unknown): string => `${k.padEnd(22)} ${v}`
  const out: string[] = [
    `${d.app.name} diagnostic report`,
    `Made ${d.generatedAt}. Made on this computer and only saved where you chose. Check it before sharing it.`,
    '',
    '== App',
    line('Version', d.app.version),
    line('Build commit', d.app.commit),
    line('Installed build', d.app.packaged ? 'yes' : 'no (development)'),
    line('Electron / Chromium', `${d.app.electron} / ${d.app.chrome}`),
    line('Node.js', d.app.node),
    '',
    '== Computer',
    line('System', `${d.system.platform} ${d.system.release} (${d.system.arch})`),
    line('Processor', `${d.system.cpu} (${d.system.cores} threads)`),
    line('Memory', `${d.system.ramGB} GB`),
    line('Graphics', d.system.gpus.length ? d.system.gpus.join('; ') : 'unknown'),
    line('Displays', d.system.displays.map((x) => `${x.width}×${x.height} at ${Math.round(x.scale * 100)}%`).join(', ') || 'unknown'),
    '',
    '== Library (counts only)',
    line('Schema version', d.library.schemaVersion),
    line('Your pets', d.library.userPets),
    line('Pets on the desktop', d.library.petsOnDesktop),
    line('Photos / videos', `${d.library.photos} / ${d.library.videos}`),
    line('Sounds', d.library.sounds),
    line('Animations', `${d.library.animations} (${d.library.approvedAnimations} approved)`),
    '',
    '== Features',
    line('Photo processing', d.features.worker),
    line('Desktop helper', d.features.desktopHelper ? 'available' : 'not available'),
    line('Key protection', d.features.secureStorage ? 'available' : 'not available'),
  ]
  if (d.usage) {
    out.push(
      '',
      '== Use right now',
      line('Preset in effect', `${d.usage.profile.preset}${d.usage.onBattery ? ' (on battery)' : ''}`),
      line('CPU', `${d.usage.cpuPercent.toFixed(1)}% of one core`),
      line('Memory', `${Math.round(d.usage.memoryMB)} MB`),
      ...d.usage.processes.map((p) => line(`  ${p.type} ×${p.count}`, `${p.cpuPercent.toFixed(1)}% CPU, ${Math.round(p.memoryMB)} MB`)),
    )
  }
  out.push('', '== Settings', JSON.stringify(settingsForReport(d.settings), null, 2), '', `== Recent log (last ${LOG_LINES} lines, file paths removed)`, d.log.trim() || '(empty)', '')
  return out.join('\n')
}

/** Sum Electron's per-process metrics. `percentCPUUsage` is the use since the previous call. */
export function summarizeMetrics(
  metrics: { type: string; cpu: { percentCPUUsage: number }; memory: { workingSetSize: number } }[],
  profile: AppUsage['profile'],
  onBattery: boolean,
): AppUsage {
  const byType = new Map<string, { type: string; count: number; cpuPercent: number; memoryMB: number }>()
  for (const m of metrics) {
    const t = byType.get(m.type) ?? { type: m.type, count: 0, cpuPercent: 0, memoryMB: 0 }
    t.count += 1
    t.cpuPercent += m.cpu.percentCPUUsage
    t.memoryMB += m.memory.workingSetSize / 1024
    byType.set(m.type, t)
  }
  const processes = [...byType.values()].sort((a, b) => b.memoryMB - a.memoryMB)
  return {
    cpuPercent: processes.reduce((n, p) => n + p.cpuPercent, 0),
    memoryMB: processes.reduce((n, p) => n + p.memoryMB, 0),
    processes,
    profile,
    onBattery,
  }
}
