import { useApp } from '../state'
import { DiagnosticsCard } from '../components/DiagnosticsCard'
import { Card, Kbd, SectionTitle } from '../ui'
import { PageHeader } from './Home'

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
          <dt className="font-medium">Toys</dt>
          <dd className="text-muted">
            Right-click your pet → Play with a toy: a laser dot, ball, feather, toy mouse or butterfly. Pets with a walking
            animation chase it; others watch it. Put it away from the same menu or the tray.
          </dd>
          <dt className="font-medium">Activity history</dt>
          <dd className="text-muted">
            At the bottom of Activities: what you and your pets did together, kept only on this computer. Turn it off or clear
            it there.
          </dd>
          <dt className="font-medium">Chat with your pet</dt>
          <dd className="text-muted">
            Optional. In AI Companion, choose Ollama to keep chats on this computer, or your own Anthropic or OpenAI key. Nothing
            is sent online until you agree, and your photos are never sent. With voice input on, press Speak to say a message:
            it’s turned into text on this computer and waits for you to press Send.
          </dd>
          <dt className="font-medium">Backups and sharing a pet</dt>
          <dd className="text-muted">
            Settings → Backup and restore saves everything in one file. To move or share one pet, use Export on its page and
            Import a pet on My Pets.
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

      <DiagnosticsCard />

      <Card>
        <SectionTitle>About</SectionTitle>
        <p className="text-sm text-muted">
          {info.name} {info.version} (build {info.commit}). Works without an internet connection, with no account and no tracking.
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
