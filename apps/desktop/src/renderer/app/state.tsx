import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  AppInfo,
  AppPage,
  JobInfo,
  DisplayInfo,
  PetPlacement,
  PetSummary,
  PlacementUpdate,
  Settings,
  SettingsPatch,
} from '@mypet/shared-types'

const api = window.mypet

export interface Route {
  page: AppPage
  petId?: string
}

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
  jobs: JobInfo[]
  route: Route
  navigate(route: Route | AppPage): void
  toast(kind: Toast['kind'], text: string): void
  /** Run an API call, showing any error as a toast. Returns undefined on failure. */
  guard<T>(fn: () => Promise<T>): Promise<T | undefined>
  refreshPets(): Promise<void>
  dismissToast(id: number): void
  updateSettings(patch: SettingsPatch): Promise<void>
  activatePet(id: string): Promise<void>
  updatePlacement(update: PlacementUpdate): Promise<void>
  /** Move a pet (default: the most recently activated one) back to its default spot. */
  resetPlacement(petId?: string): Promise<void>
  openDataFolder(): Promise<void>
}

const Ctx = createContext<AppStore | null>(null)

/** Turn Electron's "Error invoking remote method 'x': Error: message" into "message". */
export function friendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  const text = raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')
  // Validation errors arrive as a JSON list of problems: show their messages only.
  if (text.trimStart().startsWith('[')) {
    try {
      const issues = JSON.parse(text) as { message?: unknown }[]
      const messages = issues.map((i) => (typeof i.message === 'string' ? i.message : '')).filter(Boolean)
      if (messages.length) return [...new Set(messages)].join(' ')
    } catch {
      // not JSON after all
    }
  }
  return text || 'Something went wrong.'
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [pets, setPets] = useState<PetSummary[]>([])
  const [placement, setPlacement] = useState<PetPlacement | null>(null)
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [ready, setReady] = useState(false)
  const [jobs, setJobs] = useState<JobInfo[]>([])
  const [route, setRoute] = useState<Route>(() => {
    const [page, petId] = window.location.hash.slice(1).split('/') as [AppPage | '', string | undefined]
    return petId ? { page: page || 'home', petId } : { page: page || 'home' }
  })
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

  // The most recently activated pet: the one the Settings page sliders apply to.
  const activePet = useMemo(() => pets.filter((p) => p.isActive && !p.isHidden).at(-1) ?? pets.find((p) => p.isActive) ?? null, [pets])

  const refreshPets = useCallback(async () => {
    await guard(async () => setPets(await api.listPets()))
  }, [guard])
  const refreshDisplays = useCallback(() => guard(async () => setDisplays(await api.listDisplays())), [guard])

  useEffect(() => {
    let alive = true
    void (async () => {
      await guard(async () => {
        const [i, s, p, d, j] = await Promise.all([api.getAppInfo(), api.getSettings(), api.listPets(), api.listDisplays(), api.listJobs()])
        if (!alive) return
        setJobs(j)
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
      api.onJobsChanged((j) => setJobs(j)),
      api.onNavigate((t) => setRoute(t.petId ? { page: t.page, petId: t.petId } : { page: t.page })),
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
    jobs,
    route,
    navigate: (r) => {
      setRoute(typeof r === 'string' ? { page: r } : r)
      document.querySelector('main')?.scrollTo({ top: 0 })
    },
    toast,
    guard,
    refreshPets,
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
    resetPlacement: async (petId) => {
      const pet = petId ? pets.find((p) => p.id === petId) : activePet
      if (!pet) return
      const next = await guard(() => api.resetPlacement(pet.id))
      if (next) {
        if (pet.id === activePet?.id) setPlacement(next)
        toast('info', `${pet.name} is back in the bottom-right corner.`)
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
