import { ipcMain, type WebContents } from 'electron'
import { IPC_SPEECH as V, SPEECH_MODELS, type SpeechModel } from '@mypet/shared-types'
import { trusted } from './ipc'
import { microphoneGate } from './security'
import type { SpeechService } from './services/speech-service'

const model = (m: unknown): SpeechModel => {
  if (typeof m !== 'string' || !(SPEECH_MODELS as readonly string[]).includes(m)) throw new Error('Unknown speech model.')
  return m as SpeechModel
}

/** Voice input, for the app page only. */
export function registerSpeechIpc(speech: SpeechService, isAppWindow: (wc: WebContents) => boolean): void {
  const guard = (event: Electron.IpcMainInvokeEvent): void => {
    if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
  }
  ipcMain.handle(V.status, (event) => (guard(event), speech.status()))
  ipcMain.handle(V.download, (event, m) => (guard(event), speech.downloadModel(model(m))))
  ipcMain.handle(V.cancelDownload, (event) => (guard(event), speech.cancelDownload()))
  ipcMain.handle(V.remove, (event, m) => (guard(event), speech.removeModel(model(m))))
  ipcMain.handle(V.arm, (event) => {
    guard(event)
    if (!speech.ready()) return false
    microphoneGate.arm()
    return true
  })
  ipcMain.handle(V.transcribe, (event, samples) => (guard(event), speech.transcribe(samples)))
}
