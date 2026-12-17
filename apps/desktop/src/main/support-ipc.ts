import { app, BrowserWindow, dialog, ipcMain, screen, type WebContents } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import type BetterSqlite3 from 'better-sqlite3'
import { schemaVersion } from '@mypet/database'
import { APP_CONFIG, IPC_SUPPORT as S, type AppUsage, type EngineStatus, type PerformanceProfile, type Settings } from '@mypet/shared-types'
import { electronCipher } from './companion-ipc'
import { localHardware } from './generation-ipc'
import { trusted } from './ipc'
import { buildReport, summarizeMetrics, tailLog } from './services/diagnostics'

export interface SupportDeps {
  db: BetterSqlite3.Database
  logsDir: string
  settings: () => Settings
  perf: () => PerformanceProfile
  onBattery: () => boolean
  engineStatus: () => Promise<EngineStatus>
  desktopHelper: () => boolean
  isAppWindow: (wc: WebContents) => boolean
}

export const BUILD_COMMIT = typeof __MYPET_COMMIT__ === 'string' ? __MYPET_COMMIT__ : 'unknown'

/** CPU and memory MyPet uses right now, measured by Electron for each of its processes. */
export function appUsage(d: Pick<SupportDeps, 'perf' | 'onBattery'>): AppUsage {
  return summarizeMetrics(app.getAppMetrics(), d.perf(), d.onBattery())
}

const count = (db: BetterSqlite3.Database, sql: string): number => Number((db.prepare(sql).get() as { n: number }).n)

/** Help page: the live usage line and the diagnostic report (shown first, saved only where the user chooses). */
export function registerSupportIpc(d: SupportDeps): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', d.isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }
  let lastReport: string | null = null

  handle(S.usage, () => appUsage(d))
  handle(S.diagnostics, async () => {
    const hw = await localHardware()
    let log = ''
    try {
      log = await readFile(join(d.logsDir, 'main.log'), 'utf8')
    } catch {
      // no log yet
    }
    const engine = await d.engineStatus().catch(() => null)
    lastReport = buildReport({
      generatedAt: new Date().toISOString(),
      app: {
        name: APP_CONFIG.appName,
        version: app.getVersion(),
        commit: BUILD_COMMIT,
        packaged: app.isPackaged,
        electron: process.versions.electron ?? '',
        chrome: process.versions.chrome ?? '',
        node: process.versions.node,
      },
      system: {
        platform: process.platform,
        release: os.release(),
        arch: process.arch,
        cpu: hw.cpu,
        cores: hw.cores,
        ramGB: hw.ramGB,
        gpus: hw.gpus,
        displays: screen.getAllDisplays().map((x) => ({ width: x.size.width, height: x.size.height, scale: x.scaleFactor })),
      },
      library: {
        schemaVersion: schemaVersion(d.db),
        userPets: count(d.db, "SELECT COUNT(*) AS n FROM pets WHERE origin = 'user'"),
        petsOnDesktop: count(d.db, 'SELECT COUNT(*) AS n FROM pet_placement WHERE is_active = 1'),
        photos: count(d.db, "SELECT COUNT(*) AS n FROM pet_media WHERE kind = 'photo'"),
        videos: count(d.db, "SELECT COUNT(*) AS n FROM pet_media WHERE kind = 'video'"),
        sounds: count(d.db, "SELECT COUNT(*) AS n FROM pet_media WHERE kind = 'sound'"),
        animations: count(d.db, "SELECT COUNT(*) AS n FROM pet_animations WHERE status = 'ready'"),
        approvedAnimations: count(d.db, "SELECT COUNT(*) AS n FROM pet_animations WHERE status = 'ready' AND approved = 1"),
      },
      features: {
        worker: engine ? (engine.available ? 'ready' : 'not available') : 'unknown',
        desktopHelper: d.desktopHelper(),
        secureStorage: electronCipher.available(),
      },
      settings: d.settings(),
      usage: appUsage(d),
      log: tailLog(log),
    })
    return lastReport
  })
  handle(S.saveDiagnostics, async () => {
    if (!lastReport) return null
    const options: Electron.SaveDialogOptions = {
      title: 'Save diagnostic report',
      defaultPath: `MyPet diagnostic report ${new Date().toISOString().slice(0, 10)}.txt`,
      filters: [{ name: 'Text file', extensions: ['txt'] }],
    }
    const parent = BrowserWindow.getFocusedWindow()
    const r = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
    if (r.canceled || !r.filePath) return null
    await writeFile(r.filePath, lastReport, 'utf8')
    return r.filePath
  })
}
