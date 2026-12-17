import { useEffect, useState } from 'react'
import { ArchiveRestore, Download } from 'lucide-react'
import type { BackupStatus, RestoreCheck } from '@mypet/shared-types'
import { useApp } from '../state'
import { Button, Card, Modal, SectionTitle } from '../ui'

export const formatBytes = (n: number): string =>
  n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

/** Settings: make a backup of everything, or restore one (applied after a restart, keeping the current data aside). */
export function BackupCard() {
  const { guard, toast } = useApp()
  const api = window.mypet
  const [status, setStatus] = useState<BackupStatus | null>(null)
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null)
  const [check, setCheck] = useState<(RestoreCheck & { status: 'ready' }) | null>(null)
  const [restarting, setRestarting] = useState(false)

  useEffect(() => {
    void api.backupStatus().then(setStatus)
  }, [api])

  const backup = async (): Promise<void> => {
    setBusy('backup')
    const r = await guard(() => api.createBackup())
    setBusy(null)
    if (r?.file) toast('info', `Backup saved: ${r.files} files, ${formatBytes(r.bytes)}.`)
  }
  const choose = async (): Promise<void> => {
    setBusy('restore')
    const r = await guard(() => api.chooseRestore())
    setBusy(null)
    if (r?.status === 'ready') setCheck(r)
  }
  const cancel = (): void => {
    setCheck(null)
    void api.cancelRestore()
  }
  const restore = async (): Promise<void> => {
    setRestarting(true)
    const ok = await guard(async () => {
      await api.confirmRestore()
      return true
    })
    if (!ok) setRestarting(false)
  }

  return (
    <Card className="mb-5">
      <SectionTitle hint="One file with all your pets, their photos, videos and animations, wallpapers and settings. Saved API keys aren't included.">
        Backup and restore
      </SectionTitle>
      {status?.restoredKeptAt && (
        <p role="status" data-testid="restored-note" className="mb-3 rounded-xl bg-ok-soft p-3 text-sm">
          Your backup was restored. What was there before is kept in <code className="break-all">{status.restoredKeptAt}</code>; you can delete
          that folder once you're happy.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void backup()} disabled={busy !== null}>
          <Download size={18} aria-hidden="true" />
          {busy === 'backup' ? 'Saving backup…' : 'Make a backup…'}
        </Button>
        <Button onClick={() => void choose()} disabled={busy !== null}>
          <ArchiveRestore size={18} aria-hidden="true" />
          {busy === 'restore' ? 'Checking backup…' : 'Restore from a backup…'}
        </Button>
      </div>
      {check && (
        <Modal title="Restore this backup?" onClose={cancel} busy={restarting}>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm" data-testid="restore-details">
            <dt className="text-muted">Made on</dt>
            <dd>{new Date(check.createdAt).toLocaleString()}</dd>
            <dt className="text-muted">Pets</dt>
            <dd>{check.petCount}</dd>
            <dt className="text-muted">Size</dt>
            <dd>{formatBytes(check.bytes)}</dd>
            <dt className="text-muted">MyPet version</dt>
            <dd>{check.appVersion}</dd>
          </dl>
          <p className="mt-4 text-sm">
            MyPet will restart and use this backup instead of your current pets and settings. Nothing is deleted: what you have now is
            moved to the <code>backups</code> folder first. Saved API keys stay as they are.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={cancel} disabled={restarting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void restore()} disabled={restarting}>
              {restarting ? 'Restarting…' : 'Restore and restart'}
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  )
}
