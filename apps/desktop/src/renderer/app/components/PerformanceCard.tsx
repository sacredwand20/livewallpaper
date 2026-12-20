import { useEffect, useState } from 'react'
import { PERFORMANCE_LABELS, type AppUsage, type PerformancePreset } from '@mypet/shared-types'
import { useApp } from '../state'
import { Card, SectionTitle, Segmented, Switch } from '../ui'

const PRESETS: PerformancePreset[] = ['low', 'balanced', 'high']

/** Settings: the performance preset, the battery saver, and what MyPet uses right now (measured, refreshed every few seconds). */
export function PerformanceCard() {
  const { settings, updateSettings } = useApp()
  const [usage, setUsage] = useState<AppUsage | null>(null)

  useEffect(() => {
    let alive = true
    const read = (): void => {
      void window.mypet.appUsage().then((u) => alive && setUsage(u))
    }
    read()
    const t = setInterval(read, 3000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])

  if (!settings) return null
  const perf = settings.performance
  return (
    <Card className="mb-5">
      <SectionTitle hint="How smooth pets and animated wallpapers look, against how much of your computer they use.">Performance</SectionTitle>
      <Segmented
        label="Performance preset"
        value={perf.preset}
        options={PRESETS.map((p) => ({ value: p, label: PERFORMANCE_LABELS[p].label, hint: PERFORMANCE_LABELS[p].hint }))}
        onChange={(preset) => void updateSettings({ performance: { preset } })}
      />
      <p className="mt-2 text-sm text-muted">{PERFORMANCE_LABELS[perf.preset].hint}</p>
      <div className="mt-2 divide-y divide-line">
        <Switch
          label="Use Low on battery"
          description="Saves battery on a laptop; back to your choice when plugged in."
          checked={perf.batterySaver}
          onChange={(v) => void updateSettings({ performance: { batterySaver: v } })}
        />
      </div>
      <p className="mt-3 text-sm" role="status" data-testid="app-usage">
        {usage
          ? `MyPet is using ${usage.cpuPercent.toFixed(1)}% of one processor core and ${Math.round(usage.memoryMB)} MB of memory right now` +
            ` (${PERFORMANCE_LABELS[usage.profile.preset].label}${usage.onBattery && perf.batterySaver ? ', on battery' : ''}).`
          : 'Measuring…'}
      </p>
    </Card>
  )
}
