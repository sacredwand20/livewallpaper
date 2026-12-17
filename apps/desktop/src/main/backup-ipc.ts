import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import { z } from 'zod'
import { BACKUP_EXTENSION, IPC_BACKUP as B, PET_PACKAGE_EXTENSION, type ExportResult, type PetImportResult, type RestoreCheck } from '@mypet/shared-types'
import { trusted } from './ipc'
import type { BackupService } from './services/backup-service'
import type { PetService } from './services/pet-service'

const PetIdSchema = z.string().min(1).max(64)

const safeFileName = (name: string): string => name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 40) || 'pet'
const today = (): string => new Date().toISOString().slice(0, 10)

async function saveDialog(title: string, defaultName: string, ext: string, label: string): Promise<string | null> {
  const options: Electron.SaveDialogOptions = { title, defaultPath: `${defaultName}.${ext}`, filters: [{ name: label, extensions: [ext] }] }
  const parent = BrowserWindow.getFocusedWindow()
  const r = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
  if (r.canceled || !r.filePath) return null
  return r.filePath.toLowerCase().endsWith(`.${ext}`) ? r.filePath : `${r.filePath}.${ext}`
}

async function openDialog(title: string, ext: string, label: string): Promise<string | null> {
  const options: Electron.OpenDialogOptions = { title, filters: [{ name: label, extensions: [ext] }], properties: ['openFile'] }
  const parent = BrowserWindow.getFocusedWindow()
  const r = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  return r.canceled ? null : (r.filePaths[0] ?? null)
}

/**
 * Backups and pet packages, for the app page only. Every file is chosen in a dialog shown by the main
 * process, so a page can never name a path itself.
 */
export function registerBackupIpc(
  svc: BackupService,
  pets: PetService,
  isAppWindow: (wc: WebContents) => boolean,
  hooks: { imported: () => void; beforeRestart: () => void },
): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }
  let busy = false
  const once = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (busy) throw new Error('Please wait for the current backup or import to finish.')
    busy = true
    try {
      return await fn()
    } finally {
      busy = false
    }
  }

  handle(B.status, () => svc.status())
  handle(B.exportPet, (id) =>
    once(async (): Promise<ExportResult> => {
      const pet = pets.require(PetIdSchema.parse(id))
      const file = await saveDialog(`Export ${pet.name}`, safeFileName(pet.name), PET_PACKAGE_EXTENSION, 'MyPet pet package')
      if (!file) return { file: null, bytes: 0, files: 0 }
      return { file, ...(await svc.exportPet(pet.id, file)) }
    }),
  )
  handle(B.importPet, () =>
    once(async (): Promise<PetImportResult> => {
      const file = await openDialog('Import a pet', PET_PACKAGE_EXTENSION, 'MyPet pet package')
      if (!file) return { status: 'cancelled' }
      const r = await svc.importPet(file)
      if (r.status === 'imported') hooks.imported()
      return r
    }),
  )
  handle(B.importPending, () =>
    once(async () => {
      const r = await svc.importPending()
      if (r.status === 'imported') hooks.imported()
      return r
    }),
  )
  handle(B.create, () =>
    once(async (): Promise<ExportResult> => {
      const file = await saveDialog('Back up MyPet', `MyPet backup ${today()}`, BACKUP_EXTENSION, 'MyPet backup')
      if (!file) return { file: null, bytes: 0, files: 0 }
      return { file, ...(await svc.createBackup(file)) }
    }),
  )
  handle(B.chooseRestore, () =>
    once(async (): Promise<RestoreCheck> => {
      const file = await openDialog('Restore from a backup', BACKUP_EXTENSION, 'MyPet backup')
      if (!file) return { status: 'cancelled' }
      return svc.stageRestore(file)
    }),
  )
  handle(B.confirmRestore, () =>
    once(async () => {
      await svc.confirmRestore()
      hooks.beforeRestart()
      // Test runs can't follow a relaunched process: there the app just quits and the test starts it again.
      if (!(process.env.MYPET_TEST_NO_RELAUNCH === '1' && !app.isPackaged)) app.relaunch()
      setTimeout(() => app.quit(), 200)
    }),
  )
  handle(B.cancelRestore, () => once(() => svc.cancelRestore()))
}
