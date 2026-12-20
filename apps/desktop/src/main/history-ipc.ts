import { ipcMain, type WebContents } from 'electron'
import { IPC_HISTORY as H } from '@mypet/shared-types'
import { trusted } from './ipc'
import type { HistoryService } from './services/history-service'

/** The activity history, for the app page only. Queries are validated in the service. */
export function registerHistoryIpc(history: HistoryService, isAppWindow: (wc: WebContents) => boolean): void {
  ipcMain.handle(H.query, (event, query) => {
    if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
    return history.query(query)
  })
  ipcMain.handle(H.clear, (event) => {
    if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
    return history.clear()
  })
}
