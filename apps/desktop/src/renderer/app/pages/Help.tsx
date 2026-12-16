import { useApp } from '../state'
import { Card, ComingBadge, Kbd, SectionTitle } from '../ui'
import { PageHeader } from './Home'

const ROADMAP: { id: string; title: string; text: string }[] = [
  { id: 'Next', title: 'Backup and pet packages', text: 'Save all your pets and settings in one file, and share a pet with another computer.' },
  { id: 'Later', title: 'AI-made animations (optional)', text: 'New moves for your pet made from its own photos, with a tool you run yourself, always checked by you.' },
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
          <dt className="font-medium">Create your pet</dt>
          <dd className="text-muted">
            Open Create My Pet and add a sharp photo where your pet is fully visible. The background is removed on this computer;
            nothing is uploaded. Fix any mistakes with Edit: adjust the edges, erase or restore parts by hand, or crop.
          </dd>
          <dt className="font-medium">Photos only?</dt>
          <dd className="text-muted">
            A pet made from photos shows your photo with gentle simulated breathing (or completely still, if you prefer). It
            doesn't really walk. For real movement, use videos of your pet in the Animation Studio.
          </dd>
          <dt className="font-medium">Real movement</dt>
          <dd className="text-muted">
            In the Animation Studio, add a short video, choose the part where your pet walks, sits or sleeps, and make an
            animation. Each frame is processed on this computer, so it takes a while. Check it, then choose what it's for. Your
            pet only uses animations you approve, and only its own.
          </dd>
          <dt className="font-medium">Move it</dt>
          <dd className="text-muted">Press on your pet and drag. It stays inside the screen, above the taskbar.</dd>
          <dt className="font-medium">Resize it</dt>
          <dd className="text-muted">
            Hold <Kbd>Ctrl</Kbd> and scroll over your pet, use its right-click menu, or use the Size slider in Settings.
          </dd>
          <dt className="font-medium">More options</dt>
          <dd className="text-muted">Right-click your pet, or click the paw icon in the system tray near the clock.</dd>
          <dt className="font-medium">Chat with your pet</dt>
          <dd className="text-muted">
            Optional. In AI Companion, choose Ollama to keep chats on this computer, or your own Anthropic or OpenAI key. Nothing
            is sent online until you agree, and your photos are never sent.
          </dd>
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
        <SectionTitle hint="These parts are not in this version yet.">What's coming</SectionTitle>
        <ul className="space-y-3 text-sm">
          {ROADMAP.map((r) => (
            <li key={r.title} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <ComingBadge>{r.id}</ComingBadge>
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
          scikit-image. Its background was removed with BiRefNet (MIT licence), the same model this app uses for your photos. The Poppins font is under the SIL Open Font
          Licence and the icons are from Lucide (ISC licence).
        </p>
      </Card>
    </>
  )
}
