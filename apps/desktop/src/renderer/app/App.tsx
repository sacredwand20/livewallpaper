import { CircleHelp, Clapperboard, MessageCircle, House, ListChecks, Image as ImageIcon, PawPrint, Plus, Settings as SettingsIcon, X } from 'lucide-react'
import { APP_CONFIG, type AppPage } from '@mypet/shared-types'
import { useApp } from './state'
import { cx } from './ui'
import { HomePage } from './pages/Home'
import { PetsPage } from './pages/Pets'
import { SettingsPage } from './pages/Settings'
import { HelpPage } from './pages/Help'
import { CreatePetPage } from './pages/CreatePet'
import { PetDetailPage } from './pages/PetDetail'
import { StudioPage } from './pages/Studio'
import { WallpapersPage } from './pages/Wallpapers'
import { ActivitiesPage } from './pages/Activities'
import { CompanionPage } from './pages/Companion'
import { ErrorBoundary } from './components/ErrorBoundary'

const NAV: { page: AppPage; label: string; icon: typeof House }[] = [
  { page: 'home', label: 'Home', icon: House },
  { page: 'pets', label: 'My Pets', icon: PawPrint },
  { page: 'create', label: 'Create My Pet', icon: Plus },
  { page: 'studio', label: 'Animation Studio', icon: Clapperboard },
  { page: 'wallpapers', label: 'Wallpapers', icon: ImageIcon },
  { page: 'activities', label: 'Activities', icon: ListChecks },
  { page: 'companion', label: 'AI Companion', icon: MessageCircle },
  { page: 'settings', label: 'Settings', icon: SettingsIcon },
  { page: 'help', label: 'Help', icon: CircleHelp },
]

/** Which navigation entry a page belongs to. */
function navFor(page: AppPage): AppPage {
  return page === 'pet' ? 'pets' : page
}

export function App() {
  const { ready, toasts, dismissToast, info, route, navigate } = useApp()
  const page = route.page
  const current = navFor(page)

  return (
    <div className="flex h-full">
      <nav aria-label="Main" className="flex w-56 shrink-0 flex-col border-r border-line bg-side px-3 py-5">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <span className="grid size-9 place-items-center rounded-xl bg-accent text-accent-ink">
            <PawPrint size={20} aria-hidden="true" />
          </span>
          <span className="text-[15px] font-semibold leading-tight">{APP_CONFIG.appName}</span>
        </div>
        <ul className="space-y-1">
          {NAV.map(({ page: p, label, icon: Icon }) => (
            <li key={p}>
              <button
                type="button"
                onClick={() => navigate(p)}
                aria-current={current === p ? 'page' : undefined}
                className={cx(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  current === p ? 'bg-card text-ink shadow-sm' : 'text-muted hover:bg-soft hover:text-ink',
                )}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-auto px-3 text-xs text-muted">{info ? `Version ${info.version} · milestone ${info.milestone} · build ${info.commit}` : ''}</div>
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 py-8">
          <ErrorBoundary key={`${page}:${route.petId ?? ''}`}>
            {!ready ? (
              <p className="text-sm text-muted">Loading…</p>
            ) : page === 'pets' ? (
              <PetsPage />
            ) : page === 'create' ? (
              <CreatePetPage key={route.petId ? 'resume' : 'new'} />
            ) : page === 'pet' && route.petId ? (
              <PetDetailPage key={route.petId} />
            ) : page === 'studio' ? (
              <StudioPage key={route.petId ?? 'pick'} />
            ) : page === 'wallpapers' ? (
              <WallpapersPage />
            ) : page === 'activities' ? (
              <ActivitiesPage />
            ) : page === 'companion' ? (
              <CompanionPage />
            ) : page === 'settings' ? (
              <SettingsPage />
            ) : page === 'help' ? (
              <HelpPage />
            ) : (
              <HomePage />
            )}
          </ErrorBoundary>
        </div>
      </main>

      <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-10 flex w-96 flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg',
              t.kind === 'error' ? 'border-warn bg-warn-soft text-ink' : 'border-line bg-card text-ink',
            )}
          >
            <span className="flex-1">{t.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="text-muted hover:text-ink">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
