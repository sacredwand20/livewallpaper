import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  AppInfo,
  DisplayInfo,
  PetPlacement,
  PetSummary,
  PlacementUpdate,
  Settings,
  SettingsPatch,
} from '@mypet/shared-types'

const api = window.mypet

export interface Toast {
  id: number
  kind: 'error' | 'info'
  text: string
}

interface AppStore {
  ready: boolean
  info: AppInfo | null
  settings: Settings | null
  pets: PetSummary[]
  activePet: PetSummary | null
  placement: PetPlacement | null
  displays: DisplayInfo[]
  toasts: Toast[]
  dismissToast(id: number): void
  updateSettings(patch: SettingsPatch): Promise<void>
  activatePet(id: string): Promise<void>
  updatePlacement(update: PlacementUpdate): Promise<void>
  resetPlacement(): Promise<void>
  openDataFolder(): Promise<void>
}

const Ctx = createContext<AppStore | null>(null)

/** Turn Electron's "Error invoking remote method 'x': Error: message" into "message". */
export function friendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  return raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '') || 'Something went wrong.'
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [pets, setPets] = useState<PetSummary[]>([])
  const [placement, setPlacement] = useState<PetPlacement | null>(null)
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [ready, setReady] = useState(false)
  const toastId = useRef(0)

  const toast = useCallback((kind: Toast['kind'], text: string) => {
    const id = ++toastId.current
    setToasts((t) => [...t.slice(-2), { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const guard = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn()
      } catch (err) {
        toast('error', friendlyError(err))
        return undefined
      }
    },
    [toast],
  )

  const activePet = useMemo(() => pets.find((p) => p.isActive) ?? null, [pets])

  const refreshPets = useCallback(() => guard(async () => setPets(await api.listPets())), [guard])
  const refreshDisplays = useCallback(() => guard(async () => setDisplays(await api.listDisplays())), [guard])

  useEffect(() => {
    let alive = true
    void (async () => {
      await guard(async () => {
        const [i, s, p, d] = await Promise.all([api.getAppInfo(), api.getSettings(), api.listPets(), api.listDisplays()])
        if (!alive) return
        setInfo(i)
        setSettings(s)
        setPets(p)
        setDisplays(d)
      })
      if (alive) setReady(true)
    })()
    const offs = [
      api.onSettingsChanged((s) => setSettings(s)),
      api.onPetsChanged(() => void refreshPets()),
      api.onPlacementChanged((p) => setPlacement((cur) => (cur && cur.petId !== p.petId ? cur : p))),
    ]
    const onFocus = (): void => void refreshDisplays()
    window.addEventListener('focus', onFocus)
    return () => {
      alive = false
      offs.forEach((off) => off())
      window.removeEventListener('focus', onFocus)
    }
  }, [guard, refreshPets, refreshDisplays])

  useEffect(() => {
    if (!activePet) {
      setPlacement(null)
      return
    }
    void guard(async () => setPlacement(await api.getPlacement(activePet.id)))
  }, [activePet, guard])

  const store: AppStore = {
    ready,
    info,
    settings,
    pets,
    activePet,
    placement,
    displays,
    toasts,
    dismissToast: (id) => setToasts((t) => t.filter((x) => x.id !== id)),
    updateSettings: async (patch) => {
      const next = await guard(() => api.updateSettings(patch))
      if (next) setSettings(next)
    },
    activatePet: async (id) => {
      await guard(() => api.activatePet(id))
      await refreshPets()
    },
    updatePlacement: async (update) => {
      const next = await guard(() => api.updatePlacement(update))
      if (next) setPlacement(next)
    },
    resetPlacement: async () => {
      if (!activePet) return
      const next = await guard(() => api.resetPlacement(activePet.id))
      if (next) {
        setPlacement(next)
        toast('info', `${activePet.name} is back in the bottom-right corner.`)
      }
    },
    openDataFolder: async () => {
      await guard(() => api.openDataFolder())
    },
  }

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useApp(): AppStore {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside AppStateProvider')
  return v
}
