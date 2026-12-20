import { app, BrowserWindow, dialog, ipcMain, type WebContents } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import os from 'node:os'
import { GenerationRequestSchema, IPC_GENERATION as G, MAX_WORKFLOW_BYTES, type LocalHardware } from '@mypet/shared-types'
import { trusted } from './ipc'
import { GenerationError, type ComfyClient, type GenerationService } from './services/generation-service'

/** What this computer has, so the user can judge whether a video model will run. Read locally only. */
export async function localHardware(): Promise<LocalHardware> {
  const cpus = os.cpus()
  let gpus: string[] = []
  try {
    const info = (await app.getGPUInfo('complete')) as { gpuDevice?: { deviceString?: string; vendorId?: number; deviceId?: number }[] }
    gpus = (info.gpuDevice ?? []).map((g) => g.deviceString || `Graphics adapter ${(g.vendorId ?? 0).toString(16)}:${(g.deviceId ?? 0).toString(16)}`)
  } catch {
    // not available on this system
  }
  return { cpu: cpus[0]?.model.trim() ?? 'Unknown', cores: cpus.length, ramGB: Math.round(os.totalmem() / 1024 ** 3), gpus: [...new Set(gpus)] }
}

/** Generation is reachable from the app page only; the workflow file is chosen in a dialog here. */
export function registerGenerationIpc(svc: GenerationService, comfy: ComfyClient, isAppWindow: (wc: WebContents) => boolean): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }
  handle(G.check, () => comfy.check())
  handle(G.hardware, () => localHardware())
  handle(G.workflow, async () => (await svc.workflow())?.info ?? null)
  handle(G.chooseWorkflow, async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Choose a ComfyUI workflow (API format)',
      filters: [{ name: 'ComfyUI workflow (API format)', extensions: ['json'] }],
      properties: ['openFile'],
    }
    const parent = BrowserWindow.getFocusedWindow()
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    const file = result.canceled ? undefined : result.filePaths[0]
    if (!file) return null
    const info = await stat(file)
    if (info.size > MAX_WORKFLOW_BYTES) throw new GenerationError('That workflow file is too large.')
    return svc.saveWorkflow(basename(file), await readFile(file, 'utf8'))
  })
  handle(G.removeWorkflow, () => svc.removeWorkflow())
  handle(G.start, (req) => svc.start(GenerationRequestSchema.parse(req)))
  handle(G.cancel, () => svc.cancel())
  handle(G.status, () => svc.status())
}
