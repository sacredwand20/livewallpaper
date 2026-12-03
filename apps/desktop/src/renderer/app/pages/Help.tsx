import { useApp } from '../state'
import { Card, ComingBadge, Kbd, SectionTitle } from '../ui'
import { PageHeader } from './Home'

const ROADMAP: { id: string; title: string; text: string }[] = [
  { id: '1B', title: 'Your own pet from a photo', text: 'Choose a photo, remove the background automatically on this computer, preview, and put your pet on the desktop.' },
  { id: '1C', title: 'Pets from videos', text: 'Turn short clips of your pet into smooth animations.' },
  { id: '1D', title: 'A pet that moves on its own', text: 'Wandering, sitting and sleeping, and reactions to your mouse.' },
  { id: '1E', title: 'Installer', text: 'A Windows installer with everything included.' },
]

export function HelpPage() {
  const { info } = useApp()
  if (!info) return null
  return (
    <>
      <PageHeader title="Help" subtitle="How to use your desktop pet." />

      <Card className="mb-5">
        <SectionTitle>Using your pet</SectionTitle>
        <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-[12rem_1fr]">
          <dt className="font-medium">Move it</dt>
          <dd className="text-muted">Press on your pet and drag. It stays inside the screen, above the taskbar.</dd>
          <dt className="font-medium">Resize it</dt>
          <dd className="text-muted">
            Hold <Kbd>Ctrl</Kbd> and scroll over your pet, use its right-click menu, or use the Size slider in Settings.
          </dd>
          <dt className="font-medium">More options</dt>
          <dd className="text-muted">Right-click your pet, or click the paw icon in the system tray near the clock.</dd>
          <dt className="font-medium">Close this window</dt>
          <dd className="text-muted">Your pet stays on the desktop. To stop the app, choose Quit from the tray icon.</dd>
          <dt className="font-medium">Pet missing or stuck?</dt>
          <dd className="text-muted">
            Press <Kbd>{info.recoveryShortcut}</Kbd>. It shows your pet, makes it clickable again and moves it back to the
            bottom-right corner.
            {!info.recoveryShortcutRegistered && (
              <span className="mt-1 block text-warn">
                Another app is using this shortcut, so it isn't available right now. Use the tray icon instead.
              </span>
            )}
          </dd>
          {!info.clickThroughSupported && (
            <>
              <dt className="font-medium">On this system</dt>
              <dd className="text-muted">
                Clicks on the empty space right next to your pet don't reach the desktop here. They do on Windows.
              </dd>
            </>
          )}
        </dl>
      </Card>

      <Card className="mb-5">
        <SectionTitle hint="This version is an early foundation. These parts are next.">What's coming</SectionTitle>
        <ul className="space-y-3 text-sm">
          {ROADMAP.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <ComingBadge>Milestone {r.id}</ComingBadge>
              <span className="font-medium">{r.title}</span>
              <span className="text-muted">{r.text}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <SectionTitle>About</SectionTitle>
        <p className="text-sm text-muted">
          {info.name} {info.version}. Works without an internet connection, with no account and no tracking.
        </p>
        <p className="mt-2 text-sm text-muted">
          The sample cat photo is “Chelsea the cat” by Stefan van der Walt, released under CC0 and distributed with
          scikit-image. Its background was removed with BiRefNet (MIT licence). The Poppins font is under the SIL Open Font
          Licence and the icons are from Lucide (ISC licence).
        </p>
      </Card>
    </>
  )
}
