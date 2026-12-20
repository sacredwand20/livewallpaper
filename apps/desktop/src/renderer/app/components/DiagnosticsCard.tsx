import { useState } from 'react'
import { FileText } from 'lucide-react'
import { useApp } from '../state'
import { Button, Card, Modal, SectionTitle } from '../ui'

/** Help: a report to help with a problem. Shown in full first; saved only where the user chooses; never sent anywhere. */
export function DiagnosticsCard() {
  const { guard, toast } = useApp()
  const [report, setReport] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const make = async (): Promise<void> => {
    setBusy(true)
    const r = await guard(() => window.mypet.diagnosticReport())
    setBusy(false)
    if (r) setReport(r)
  }
  const save = async (): Promise<void> => {
    const where = await guard(() => window.mypet.saveDiagnosticReport())
    if (where) {
      toast('info', 'Diagnostic report saved.')
      setReport(null)
    }
  }

  return (
    <Card className="mb-5">
      <SectionTitle hint="If something goes wrong, this report helps someone help you. You see everything in it first, and it is only saved where you choose: MyPet never sends it anywhere.">
        Diagnostic report
      </SectionTitle>
      <Button onClick={() => void make()} disabled={busy}>
        <FileText size={18} aria-hidden="true" />
        {busy ? 'Making report…' : 'Make a diagnostic report…'}
      </Button>
      {report !== null && (
        <Modal title="Diagnostic report" onClose={() => setReport(null)} wide>
          <p className="mb-3 text-sm text-muted">
            Versions, your computer's hardware, counts (not names) of pets and files, your settings and the end of MyPet's log with
            file paths removed. No photos, chats, notes, names or keys.
          </p>
          <textarea
            readOnly
            aria-label="Report contents"
            data-testid="diagnostic-report"
            value={report}
            className="h-80 w-full resize-none rounded-xl border border-line bg-soft p-3 font-mono text-xs"
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReport(null)}>
              Close
            </Button>
            <Button variant="primary" onClick={() => void save()}>
              Save report…
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  )
}
