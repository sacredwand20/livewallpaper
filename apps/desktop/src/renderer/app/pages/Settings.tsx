import { BackupCard } from '../components/BackupCard'
import { PerformanceCard } from '../components/PerformanceCard'
import { FolderOpen } from 'lucide-react'
import { PET_OPACITY_MAX, PET_OPACITY_MIN, PET_SCALE_MAX, PET_SCALE_MIN, type Theme } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Card, Kbd, SectionTitle, Segmented, Slider, Switch, cx, inputClass } from '../ui'
import { PageHeader } from './Home'

const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'Match Windows' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

export function SettingsPage() {
  const { settings, info, activePet, placement, displays, updateSettings, updatePlacement, resetPlacement, openDataFolder } =
    useApp()
  if (!settings || !info) return null
  const d = settings.display
  const pct = (v: number): string => `${Math.round(v * 100)}%`
  const currentDisplay = placement?.displayKey ?? displays.find((x) => x.primary)?.key ?? ''

  return (
    <>
      <PageHeader title="Settings" subtitle="Changes apply straight away and are remembered." />

      <Card className="mb-5">
        <SectionTitle hint={activePet ? `These apply to ${activePet.name}.` : 'Choose a pet first to change its size.'}>
          Desktop pet
        </SectionTitle>
        <div className="divide-y divide-line">
          <Switch label="Show pet on desktop" checked={d.petVisible} onChange={(v) => void updateSettings({ display: { petVisible: v } })} />
          <Switch
            label="Keep pet on top of other windows"
            description="When off, open windows can cover your pet."
            checked={d.alwaysOnTop && !d.desktopOnly}
            disabled={d.desktopOnly}
            onChange={(v) => void updateSettings({ display: { alwaysOnTop: v } })}
          />
          <Switch
            label="Desktop only"
            description={
              info.desktopHelperAvailable
                ? 'Pets stay on the desktop, behind every open window, and can still be clicked and dragged. Replaces "keep on top".'
                : 'Needs Windows (the installed app includes the small helper this uses).'
            }
            checked={d.desktopOnly}
            disabled={!info.desktopHelperAvailable}
            onChange={(v) => void updateSettings({ display: { desktopOnly: v } })}
          />
          <Switch
            label="Let clicks pass through pet"
            description={
              <>
                Your pet can't be dragged or clicked while this is on. Turn it off from the tray icon, or press{' '}
                <Kbd>{info.recoveryShortcut}</Kbd>.
              </>
            }
            checked={d.interaction === 'click-through'}
            onChange={(v) => void updateSettings({ display: { interaction: v ? 'click-through' : 'interactive' } })}
          />
          <Slider
            label="Size"
            value={placement?.scale ?? 1}
            min={PET_SCALE_MIN}
            max={PET_SCALE_MAX}
            step={0.05}
            format={pct}
            disabled={!activePet}
            onCommit={(scale) => activePet && void updatePlacement({ petId: activePet.id, scale })}
          />
          <Slider
            label="Opacity"
            value={placement?.opacity ?? 1}
            min={PET_OPACITY_MIN}
            max={PET_OPACITY_MAX}
            step={0.05}
            format={pct}
            disabled={!activePet}
            onCommit={(opacity) => activePet && void updatePlacement({ petId: activePet.id, opacity })}
          />
          {displays.length > 1 && (
            <div className="flex items-center justify-between gap-6 py-3">
              <label htmlFor="display-select" className="text-sm font-medium">
                Show on display
              </label>
              <select
                id="display-select"
                className="rounded-lg border border-line bg-card px-3 py-2 text-sm"
                value={currentDisplay}
                disabled={!activePet}
                onChange={(e) => activePet && void updatePlacement({ petId: activePet.id, displayKey: e.target.value })}
              >
                {displays.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex items-center justify-between gap-6 py-3">
            <div>
              <p className="text-sm font-medium">Position</p>
              <p className="mt-0.5 text-sm text-muted">Drag your pet to move it, or put it back in the bottom-right corner.</p>
            </div>
            <Button disabled={!activePet} onClick={() => void resetPlacement()}>
              Reset position
            </Button>
          </div>
        </div>
      </Card>

      <Card className="mb-5">
        <SectionTitle hint="Each pet's own settings are on its page in My Pets.">Pet activity</SectionTitle>
        <div className="divide-y divide-line">
          <Switch
            label="Pets do things on their own"
            description="Sitting, sleeping, walking and more, depending on each pet's personality and the artwork it has. When off, pets stay in their idle pose."
            checked={settings.activity.autonomous}
            onChange={(v) => void updateSettings({ activity: { autonomous: v } })}
          />
          <Switch
            label="Nap while I'm away"
            description="Pets with sleeping artwork sleep when the keyboard and mouse haven't been used for a while. Only that idle time is read."
            checked={settings.activity.sleepWhenAway}
            onChange={(v) => void updateSettings({ activity: { sleepWhenAway: v } })}
          />
          <Switch
            label="Hold still during full-screen apps and games"
            description={info.desktopHelperAvailable ? 'Pets pause while a full-screen window is in front.' : 'Needs Windows.'}
            checked={settings.activity.pauseInFullscreen}
            disabled={!info.desktopHelperAvailable}
            onChange={(v) => void updateSettings({ activity: { pauseInFullscreen: v } })}
          />
          <div className="py-3">
            <Switch
              label="Quiet hours"
              description="Pets stay calm at these times: no running about and fewer lively moves."
              checked={settings.activity.quietHours !== null}
              onChange={(v) => void updateSettings({ activity: { quietHours: v ? { from: '22:00', to: '07:00' } : null } })}
            />
            {settings.activity.quietHours && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label htmlFor="quiet-from">From</label>
                <input
                  id="quiet-from"
                  type="time"
                  className={inputClass + ' w-32'}
                  value={settings.activity.quietHours.from}
                  onChange={(e) => e.target.value && void updateSettings({ activity: { quietHours: { from: e.target.value, to: settings.activity.quietHours?.to ?? '07:00' } } })}
                />
                <label htmlFor="quiet-to">to</label>
                <input
                  id="quiet-to"
                  type="time"
                  className={inputClass + ' w-32'}
                  value={settings.activity.quietHours.to}
                  onChange={(e) => e.target.value && void updateSettings({ activity: { quietHours: { from: settings.activity.quietHours?.from ?? '22:00', to: e.target.value } } })}
                />
              </div>
            )}
          </div>
          <Slider
            label="Away after"
            value={settings.activity.awayMinutes}
            min={1}
            max={60}
            step={1}
            format={(v) => `${v} min`}
            disabled={!settings.activity.sleepWhenAway}
            onCommit={(awayMinutes) => void updateSettings({ activity: { awayMinutes } })}
          />
        </div>
      </Card>

      <Card className="mb-5">
        <SectionTitle hint="Optional. Pets never get ill, run away or die, whatever you choose.">Pet care</SectionTitle>
        <Segmented
          label="Pet care"
          value={settings.care.mode}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'companion', label: 'Companion mode' },
            { value: 'care', label: 'Care mode' },
          ]}
          onChange={(mode) => void updateSettings({ care: { mode } })}
        />
        <p className="mt-2 text-sm text-muted" data-testid="care-mode-hint">
          {settings.care.mode === 'off'
            ? 'No needs. Feed, Give water and Play in the pet menu still make your pet react.'
            : settings.care.mode === 'companion'
              ? 'Gentle: food, water, energy and affection go down slowly while the pet is on your desktop, never below 40%, and the pet never asks.'
              : 'Needs can go lower (never below 10%), and the pet politely asks for food, water or attention, at most every two hours.'}
        </p>
        <p className="mt-1 text-sm text-muted">Reminders, tasks and the focus timer are on the Activities page.</p>
      </Card>

      <Card className="mb-5">
        <SectionTitle hint="Pets only play sounds you added yourself, on each pet's page.">Sounds</SectionTitle>
        <div className="divide-y divide-line">
          <Switch label="Pet sounds" checked={settings.sound.enabled} onChange={(v) => void updateSettings({ sound: { enabled: v } })} />
          <div className="py-3">
            <Slider
              label="Volume"
              value={settings.sound.volume}
              min={0}
              max={1}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              disabled={!settings.sound.enabled}
              onCommit={(volume) => void updateSettings({ sound: { volume } })}
            />
          </div>
          <Switch
            label="Quiet during quiet hours"
            checked={settings.sound.muteInQuietHours}
            disabled={!settings.sound.enabled}
            onChange={(v) => void updateSettings({ sound: { muteInQuietHours: v } })}
          />
          <Switch
            label="Quiet during focus sessions"
            checked={settings.sound.muteWhenFocused}
            disabled={!settings.sound.enabled}
            onChange={(v) => void updateSettings({ sound: { muteWhenFocused: v } })}
          />
          <Switch
            label="Soft chime when a pet has a message"
            description="A short tone made by the app."
            checked={settings.sound.messageChime}
            disabled={!settings.sound.enabled}
            onChange={(v) => void updateSettings({ sound: { messageChime: v } })}
          />
        </div>
      </Card>

      <Card className="mb-5">
        <SectionTitle>Startup</SectionTitle>
        <div className="divide-y divide-line">
          <Switch
            label="Start with Windows"
            description={info.launchAtLoginSupported ? 'Your pet appears when you sign in.' : 'Available in the installed app.'}
            checked={settings.startup.launchAtLogin}
            disabled={!info.launchAtLoginSupported}
            onChange={(v) => void updateSettings({ startup: { launchAtLogin: v } })}
          />
          <Switch
            label="Start quietly"
            description="When starting with Windows, show only the pet, not this window."
            checked={settings.startup.startHidden}
            disabled={!info.launchAtLoginSupported || !settings.startup.launchAtLogin}
            onChange={(v) => void updateSettings({ startup: { startHidden: v } })}
          />
        </div>
      </Card>

      <Card className="mb-5">
        <SectionTitle>Appearance</SectionTitle>
        <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-xl border border-line bg-soft p-1">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={settings.appearance.theme === t.value}
              onClick={() => void updateSettings({ appearance: { theme: t.value } })}
              className={cx(
                'rounded-lg px-4 py-1.5 text-sm font-medium',
                settings.appearance.theme === t.value ? 'bg-card shadow-sm' : 'text-muted hover:text-ink',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Card>

      <PerformanceCard />

      <BackupCard />

      <Card>
        <SectionTitle hint="Your pets, photos and settings stay on this computer. Nothing is uploaded and nothing is tracked.">
          Privacy and data
        </SectionTitle>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <code className="min-w-0 break-all rounded-lg bg-soft px-3 py-2 text-xs">{info.dataDir}</code>
          <Button onClick={() => void openDataFolder()}>
            <FolderOpen size={18} aria-hidden="true" />
            Open data folder
          </Button>
        </div>
      </Card>
    </>
  )
}
