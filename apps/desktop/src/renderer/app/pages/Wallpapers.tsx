import { useCallback, useEffect, useState } from 'react'
import { Eye, Image as ImageIcon, Monitor, Palette, Plus, RotateCcw, Trash2, Trees } from 'lucide-react'
import {
  ENVIRONMENTS,
  MAX_WALLPAPER_PETS,
  type EnvironmentId,
  type WallpaperProfile,
  type WallpaperStatus,
} from '@mypet/shared-types'
import { useApp } from '../state'
import { Badge, Button, Card, ConfirmDialog, Field, Modal, SectionTitle, Segmented, Slider, Switch, inputClass } from '../ui'
import { PageHeader } from './Home'

const api = window.mypet

const SCENE_COLORS: Record<EnvironmentId, string> = {
  meadow: 'linear-gradient(#6ec3f4, #d8f1ff 70%, #6cae55 70%)',
  night: 'linear-gradient(#0a1030, #2d3567 75%, #141b38 75%)',
  beach: 'linear-gradient(#7cc8f2, #e3f6ff 50%, #2f8fc2 50%, #5fc0d8 75%, #f1dca7 75%)',
  snow: 'linear-gradient(#9fb2c8, #e4ebf3 75%, #fbfcfe 75%)',
  room: 'linear-gradient(#efe2cf 70%, #b07b4f 70%)',
}

function Thumb({ w }: { w: WallpaperProfile }) {
  const box = 'aspect-video w-full overflow-hidden rounded-xl border border-line'
  if (w.kind === 'image' && w.fileUrl) return <img src={w.fileUrl} alt="" className={`${box} object-cover`} />
  if (w.kind === 'video' && w.fileUrl) return <video src={w.fileUrl} muted preload="metadata" className={`${box} object-cover`} />
  const background = w.kind === 'environment' && w.environment ? SCENE_COLORS[w.environment] : w.color
  return <div aria-hidden="true" className={box} style={{ background }} />
}

function kindLabel(w: WallpaperProfile): string {
  if (w.kind === 'environment') return `Scene: ${ENVIRONMENTS.find((e) => e.id === w.environment)?.name ?? 'scene'}`
  if (w.kind === 'video') return 'Video'
  if (w.kind === 'image') return w.animated ? 'Animated picture' : 'Picture'
  return 'Plain colour'
}

export function WallpapersPage() {
  const { pets, settings, updateSettings, guard, toast } = useApp()
  const [status, setStatus] = useState<WallpaperStatus | null>(null)
  const [list, setList] = useState<WallpaperProfile[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<WallpaperProfile | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    await guard(async () => {
      const [s, l] = await Promise.all([api.wallpaperStatus(), api.listWallpapers()])
      setStatus(s)
      setList(l)
    })
  }, [guard])

  useEffect(() => {
    void refresh()
    return api.onWallpaperStatus((s) => {
      setStatus(s)
      void api.listWallpapers().then(setList)
    })
  }, [refresh])

  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    try {
      const r = await guard(fn)
      await refresh()
      return r
    } finally {
      setBusy(false)
    }
  }

  const addFile = async (): Promise<void> => {
    const [path] = await api.pickFiles('wallpaper')
    if (!path) return
    const r = await run(() => api.importWallpaper(path))
    if (r) {
      toast('info', r.duplicate ? `You already have this one: "${r.profile.name}".` : `Added "${r.profile.name}".`)
      setEditing(r.profile.id)
    }
    setAdding(false)
  }

  const addScene = async (environment: EnvironmentId): Promise<void> => {
    const name = ENVIRONMENTS.find((e) => e.id === environment)?.name ?? 'Scene'
    const p = await run(() => api.createWallpaper({ name, kind: 'environment', environment }))
    if (p) setEditing(p.id)
    setAdding(false)
  }

  const addColor = async (): Promise<void> => {
    const p = await run(() => api.createWallpaper({ name: 'Plain colour', kind: 'color', color: '#2f3b52' }))
    if (p) setEditing(p.id)
    setAdding(false)
  }

  const supported = status?.supported ?? false
  const enabled = status?.enabled ?? false
  const ws = settings?.wallpaper
  const editingProfile = list.find((w) => w.id === editing) ?? null

  return (
    <>
      <PageHeader
        title="Live wallpaper"
        subtitle="Your pets living in your desktop background: a scene, your own picture or a video. It sits under your desktop icons."
      />

      <Card className="mb-5">
        <SectionTitle hint={supported ? 'Choose which wallpaper each display shows.' : undefined}>Live wallpaper</SectionTitle>
        {!supported && (
          <p className="mb-3 rounded-xl bg-soft p-3 text-sm" data-testid="wallpaper-unsupported">
            Live wallpapers need Windows 10 or 11 and the desktop helper that comes with the installed app. On this computer
            you can still <strong>preview</strong> wallpapers in a window. A preview is not your real wallpaper.
          </p>
        )}
        <Switch
          label="Live wallpaper"
          description={supported ? 'Shows the wallpaper chosen below behind your desktop icons. Turning it off shows your Windows wallpaper again.' : 'Not available on this computer.'}
          checked={enabled}
          disabled={!supported || busy}
          onChange={(on) => void run(() => api.setWallpaperEnabled(on))}
        />
        {status && supported && (
          <ul className="mt-2 divide-y divide-line" aria-label="Displays">
            {status.displays.map((d) => (
              <li key={d.key} className="flex flex-wrap items-center gap-3 py-3">
                <Monitor size={18} aria-hidden="true" className="text-muted" />
                <span className="min-w-0 flex-1 text-sm">{d.label}</span>
                <select
                  aria-label={`Wallpaper for ${d.label}`}
                  className={`${inputClass} w-56`}
                  value={d.profileId ?? ''}
                  disabled={busy}
                  onChange={(e) => void run(() => api.assignWallpaper(d.key, e.target.value || null))}
                >
                  <option value="">Off (Windows wallpaper)</option>
                  {list.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                {d.state === 'live' && enabled ? (
                  <Badge tone="ok">Live</Badge>
                ) : d.state === 'failed' ? (
                  <Badge tone="warn" title={d.error ?? undefined}>
                    Couldn't place it
                  </Badge>
                ) : (
                  <Badge>Off</Badge>
                )}
                {d.state === 'failed' && d.error && <p className="w-full text-sm text-warn">{d.error}</p>}
              </li>
            ))}
          </ul>
        )}
        {ws && (
          <div className="mt-2 border-t border-line">
            <Switch
              label="Pets react to the mouse on the desktop"
              description="While the mouse is over the bare desktop (not over an app), pets notice it: stroke them to pet them, click to get their attention. Only the mouse position is read, never what you type."
              checked={ws.interactive}
              disabled={!supported}
              onChange={(on) => void updateSettings({ wallpaper: { interactive: on } })}
            />
            <Switch
              label="Hold still on battery"
              description="Stops animating the wallpaper while your laptop runs on battery, to save power."
              checked={ws.pauseOnBattery}
              onChange={(on) => void updateSettings({ wallpaper: { pauseOnBattery: on } })}
            />
          </div>
        )}
        {status?.paused && enabled && <p className="mt-2 text-sm text-muted">Paused for now (locked, asleep, on battery, paused from the tray, or a full-screen app is open).</p>}
      </Card>

      <Card className="mb-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <SectionTitle hint="Scenes are drawn by MyPet. Pictures and videos you add are copied into MyPet's data folder; your files are never changed.">
            Your wallpapers
          </SectionTitle>
          <Button variant="primary" disabled={busy} onClick={() => setAdding(true)}>
            <Plus size={18} aria-hidden="true" />
            Add a wallpaper
          </Button>
        </div>
        {list.length === 0 ? (
          <p className="text-sm text-muted">No wallpapers yet. Add a scene, or one of your own pictures or videos.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Wallpapers">
            {list.map((w) => (
              <li key={w.id} className="rounded-2xl border border-line p-3" data-testid="wallpaper-card">
                <Thumb w={w} />
                <div className="mt-2 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{w.name}</p>
                    <p className="text-xs text-muted">
                      {kindLabel(w)} · {w.petIds.length ? `${w.petIds.length} pet${w.petIds.length > 1 ? 's' : ''}` : 'no pets'}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button className="px-3 py-1.5" onClick={() => setEditing(w.id)}>
                    Edit
                  </Button>
                  <Button className="px-3 py-1.5" onClick={() => void run(() => api.previewWallpaper(w.id))}>
                    <Eye size={16} aria-hidden="true" />
                    Preview
                  </Button>
                  <Button className="px-3 py-1.5" aria-label={`Delete ${w.name}`} onClick={() => setDeleting(w)}>
                    <Trash2 size={16} aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mb-5">
        <SectionTitle hint="The live wallpaper is drawn over your Windows wallpaper; it doesn't change your Windows settings. Only “Set as Windows wallpaper” does, and MyPet saves your previous one first.">
          Windows wallpaper
        </SectionTitle>
        {status?.original.saved ? (
          <p className="text-sm" data-testid="original-wallpaper">
            Saved: <strong>{status.original.fileName || 'a plain colour (no picture)'}</strong>
            {status.original.savedAt ? ` on ${new Date(status.original.savedAt).toLocaleDateString()}` : ''}.
            {status.changedWindowsWallpaper ? ' MyPet has changed your Windows wallpaper since.' : ''}
          </p>
        ) : (
          <p className="text-sm text-muted">Nothing saved yet. MyPet saves your Windows wallpaper the first time it shows a live wallpaper or changes your Windows wallpaper.</p>
        )}
        <div className="mt-3">
          <Button disabled={!supported || !status?.original.saved || busy} onClick={() => setRestoring(true)}>
            <RotateCcw size={16} aria-hidden="true" />
            Restore original wallpaper
          </Button>
        </div>
      </Card>

      {adding && (
        <Modal title="Add a wallpaper" onClose={() => setAdding(false)} busy={busy}>
          <p className="mb-3 text-sm font-medium">A scene drawn by MyPet</p>
          <ul className="grid grid-cols-2 gap-2">
            {ENVIRONMENTS.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void addScene(e.id)}
                  className="w-full rounded-xl border border-line p-2 text-left text-sm hover:bg-soft"
                >
                  <span aria-hidden="true" className="mb-1.5 block aspect-video rounded-lg" style={{ background: SCENE_COLORS[e.id] }} />
                  <span className="font-medium">{e.name}</span>
                  <span className="block text-xs text-muted">{e.description}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void addFile()}>
              <ImageIcon size={16} aria-hidden="true" />
              Your picture or video…
            </Button>
            <Button disabled={busy} onClick={() => void addColor()}>
              <Palette size={16} aria-hidden="true" />
              Plain colour
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted">Pictures: JPEG, PNG, WebP, GIF. Videos: MP4 or WebM (played without sound). Up to 1 GB.</p>
        </Modal>
      )}

      {editingProfile && (
        <WallpaperEditor
          key={editingProfile.id}
          w={editingProfile}
          pets={pets.filter((p) => p.ready)}
          supported={supported}
          onClose={() => setEditing(null)}
          onChange={(patch) => void run(() => api.updateWallpaper(editingProfile.id, patch))}
          onSetWindows={() =>
            void run(async () => {
              await api.setWindowsWallpaper(editingProfile.id)
              toast('info', 'This picture is now your Windows wallpaper. Your previous one is saved.')
            })
          }
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete this wallpaper?"
          body={<p>“{deleting.name}” will be removed from MyPet. If it uses your picture or video, only MyPet's copy is deleted; your file stays where it is.</p>}
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const id = deleting.id
            setDeleting(null)
            if (editing === id) setEditing(null)
            void run(() => api.deleteWallpaper(id))
          }}
        />
      )}

      {restoring && (
        <ConfirmDialog
          title="Restore your original wallpaper?"
          body={
            <p>
              The live wallpaper is turned off and your Windows wallpaper goes back to{' '}
              <strong>{status?.original.fileName || 'what it was before (a plain colour)'}</strong>.
            </p>
          }
          confirmLabel="Restore"
          onCancel={() => setRestoring(false)}
          onConfirm={() => {
            setRestoring(false)
            void run(async () => {
              await api.restoreOriginalWallpaper()
              toast('info', 'Your original wallpaper is back.')
            })
          }}
        />
      )}
    </>
  )
}

function WallpaperEditor({
  w,
  pets,
  supported,
  onClose,
  onChange,
  onSetWindows,
}: {
  w: WallpaperProfile
  pets: { id: string; name: string; previewUrl: string | null }[]
  supported: boolean
  onClose: () => void
  onChange: (patch: Parameters<typeof api.updateWallpaper>[1]) => void
  onSetWindows: () => void
}) {
  const [name, setName] = useState(w.name)
  const togglePet = (id: string, on: boolean): void => {
    const next = on ? [...w.petIds, id] : w.petIds.filter((p) => p !== id)
    onChange({ petIds: next })
  }
  return (
    <Modal title={`Edit “${w.name}”`} onClose={onClose}>
      <Thumb w={w} />
      <div className="mt-4 space-y-1">
        <Field label="Name" htmlFor="wallpaper-name">
          <input
            id="wallpaper-name"
            className={inputClass}
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== w.name && onChange({ name: name.trim() })}
          />
        </Field>
        {w.kind === 'environment' && (
          <Field label="Scene" htmlFor="wallpaper-scene">
            <select id="wallpaper-scene" className={inputClass} value={w.environment ?? 'meadow'} onChange={(e) => onChange({ environment: e.target.value as EnvironmentId })}>
              {ENVIRONMENTS.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {w.kind === 'color' && (
          <Field label="Colour" htmlFor="wallpaper-color">
            <input id="wallpaper-color" type="color" className="h-10 w-20 rounded-lg border border-line" value={w.color} onChange={(e) => onChange({ color: e.target.value })} />
          </Field>
        )}
        {(w.kind === 'image' || w.kind === 'video') && (
          <div className="py-2">
            <p className="mb-2 text-sm font-medium">Fit</p>
            <Segmented
              label="Fit"
              value={w.fit}
              options={[
                { value: 'cover', label: 'Fill the screen' },
                { value: 'contain', label: 'Show all of it' },
              ]}
              onChange={(fit) => onChange({ fit })}
            />
          </div>
        )}
        <div className="py-2">
          <p className="text-sm font-medium">Pets in this wallpaper</p>
          <p className="mb-2 text-sm text-muted">Up to {MAX_WALLPAPER_PETS}. They use only their own photos and animations, as on the desktop.</p>
          {pets.length === 0 ? (
            <p className="text-sm text-muted">No pets are ready yet.</p>
          ) : (
            <ul className="space-y-1">
              {pets.map((p) => {
                const on = w.petIds.includes(p.id)
                return (
                  <li key={p.id}>
                    <label className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-soft">
                      <input type="checkbox" checked={on} disabled={!on && w.petIds.length >= MAX_WALLPAPER_PETS} onChange={(e) => togglePet(p.id, e.target.checked)} />
                      {p.previewUrl && <img src={p.previewUrl} alt="" className="size-8 object-contain" />}
                      {p.name}
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <Slider label="Pet size" value={w.petScale} min={0.5} max={2} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onCommit={(petScale) => onChange({ petScale })} />
      </div>
      <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-line pt-4">
        {w.kind === 'image' && supported ? (
          <Button onClick={onSetWindows} title="Makes this picture your Windows wallpaper (still, without pets). Your current one is saved first.">
            <Trees size={16} aria-hidden="true" />
            Set as Windows wallpaper
          </Button>
        ) : (
          <span />
        )}
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  )
}
