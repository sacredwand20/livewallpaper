import { useEffect, useState } from 'react'
import { CircleHelp, House, PawPrint, Settings as SettingsIcon, X } from 'lucide-react'
import { APP_CONFIG, type AppPage } from '@mypet/shared-types'
import { useApp } from './state'
import { cx } from './ui'
import { HomePage } from './pages/Home'
import { PetsPage } from './pages/Pets'
import { SettingsPage } from './pages/Settings'
import { HelpPage } from './pages/Help'

const NAV: { page: AppPage; label: string; icon: typeof House }[] = [
  { page: 'home', label: 'Home', icon: House },
  { page: 'pets', label: 'My Pets', icon: PawPrint },
  { page: 'settings', label: 'Settings', icon: SettingsIcon },
  { page: 'help', label: 'Help', icon: CircleHelp },
]

function initialPage(): AppPage {
  const h = window.location.hash.slice(1)
  return NAV.some((n) => n.page === h) ? (h as AppPage) : 'home'
}

export function App() {
  const { ready, toasts, dismissToast, info } = useApp()
  const [page, setPage] = useState<AppPage>(initialPage)

  useEffect(() => window.mypet.onNavigate((p) => setPage(p)), [])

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
                onClick={() => setPage(p)}
                aria-current={page === p ? 'page' : undefined}
                className={cx(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                  page === p ? 'bg-card text-ink shadow-sm' : 'text-muted hover:bg-soft hover:text-ink',
                )}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-auto px-3 text-xs text-muted">
          {info ? `Version ${info.version} · milestone ${info.milestone}` : ''}
        </div>
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-8 py-8">
          {!ready ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : page === 'home' ? (
            <HomePage onNavigate={setPage} />
          ) : page === 'pets' ? (
            <PetsPage />
          ) : page === 'settings' ? (
            <SettingsPage />
          ) : (
            <HelpPage />
          )}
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
