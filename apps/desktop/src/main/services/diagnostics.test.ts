import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, PERFORMANCE_PROFILES, effectivePerformance } from '@mypet/shared-types'
import { buildReport, redactPaths, summarizeMetrics, tailLog, type DiagnosticsInput } from './diagnostics'

describe('diagnostic report', () => {
  it('removes file paths from log lines but keeps web addresses', () => {
    const log = [
      '2026-12-17T01:00:00Z [info] Starting {"version":"0.3.0","dataDir":"~/AppData/Local/MyPetDesktop"}',
      '2026-12-17T01:00:01Z [warn] Could not read C:\\Users\\sam\\Pictures\\my cat.jpg',
      '2026-12-17T01:00:02Z [warn] failed /home/sam/Videos/rex.mp4 and \\\\nas\\share\\rex.mov',
      '2026-12-17T01:00:03Z [info] Connected to http://127.0.0.1:8188/system_stats and mypet-asset://pets/x/cutout.png',
      '2026-12-17T01:00:04Z [info] Backup restored; previous data kept {"folder":"/data/backups/before-restore-1"}',
    ].join('\n')
    const out = redactPaths(log)
    expect(out).not.toMatch(/AppData|Pictures|sam|rex|Videos|before-restore/)
    expect(out).toContain('http://127.0.0.1:8188/system_stats')
    expect(out).toContain('mypet-asset://pets/x/cutout.png')
    expect(out).toContain('"dataDir":"<path>"')
  })

  it('keeps only the end of a long log', () => {
    const log = Array.from({ length: 1000 }, (_, i) => `line ${i}`).join('\n')
    const out = tailLog(log)
    expect(out).toContain('line 999')
    expect(out).not.toContain('line 600\n')
    expect(out.split('\n').length).toBeLessThanOrEqual(301)
  })

  it('has versions, hardware, counts and settings, and never agreement times', () => {
    const settings = structuredClone(DEFAULT_SETTINGS) as typeof DEFAULT_SETTINGS
    const input: DiagnosticsInput = {
      generatedAt: '2026-12-17T01:00:00Z',
      app: { name: 'MyPet Desktop', version: '0.4.0', commit: 'abc123def456', packaged: true, electron: '45.6.0', chrome: '150', node: '24' },
      system: { platform: 'win32', release: '10.0.26100', arch: 'x64', cpu: 'Test CPU', cores: 8, ramGB: 16, gpus: ['Test GPU'], displays: [{ width: 2560, height: 1440, scale: 1.5 }] },
      library: { schemaVersion: 7, userPets: 2, petsOnDesktop: 1, photos: 5, videos: 1, sounds: 2, animations: 3, approvedAnimations: 2 },
      features: { worker: 'ready', desktopHelper: true, secureStorage: true },
      settings: { ...settings, companion: { ...settings.companion, consent: { anthropic: '2026-12-01T10:00:00.000Z', openai: null } } },
      usage: summarizeMetrics([{ type: 'Browser', cpu: { percentCPUUsage: 1.5 }, memory: { workingSetSize: 102400 } }], PERFORMANCE_PROFILES.balanced, false),
      log: 'line',
    }
    const r = buildReport(input)
    for (const s of ['0.4.0', 'abc123def456', 'Test CPU (8 threads)', 'Test GPU', '2560×1440 at 150%', '3 (2 approved)', '"preset": "balanced"', '1.5% of one core', '100 MB']) {
      expect(r).toContain(s)
    }
    expect(r).toContain('"anthropic": "agreed"')
    expect(r).not.toContain('2026-12-01T10:00')
  })

  it('sums processes by type', () => {
    const u = summarizeMetrics(
      [
        { type: 'Browser', cpu: { percentCPUUsage: 1 }, memory: { workingSetSize: 200 * 1024 } },
        { type: 'Tab', cpu: { percentCPUUsage: 2 }, memory: { workingSetSize: 100 * 1024 } },
        { type: 'Tab', cpu: { percentCPUUsage: 3 }, memory: { workingSetSize: 150 * 1024 } },
      ],
      PERFORMANCE_PROFILES.low,
      true,
    )
    expect(u.cpuPercent).toBe(6)
    expect(u.memoryMB).toBe(450)
    expect(u.processes[0]).toEqual({ type: 'Tab', count: 2, cpuPercent: 5, memoryMB: 250 })
  })
})

describe('performance presets', () => {
  it('Low on battery only when the battery saver is on', () => {
    expect(effectivePerformance({ preset: 'high', batterySaver: true }, false).preset).toBe('high')
    expect(effectivePerformance({ preset: 'high', batterySaver: true }, true).preset).toBe('low')
    expect(effectivePerformance({ preset: 'high', batterySaver: false }, true).preset).toBe('high')
    expect(PERFORMANCE_PROFILES.low.petFps).toBeLessThan(PERFORMANCE_PROFILES.balanced.petFps)
    expect(PERFORMANCE_PROFILES.balanced.petFps).toBeLessThan(PERFORMANCE_PROFILES.high.petFps)
  })
})
