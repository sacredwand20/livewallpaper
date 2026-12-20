import { app, dialog, Menu, session } from 'electron'
import { join, sep } from 'node:path'
import { DatabaseTooNewError } from '@mypet/database'
import { APP_CONFIG, IPC_PETS } from '@mypet/shared-types'
import windowIcon from '../../resources/icon.png?asset'
import trayIconPng from '../../resources/tray.png?asset'
import trayIconIco from '../../resources/tray.ico?asset'
import { loadBuiltinPets } from './builtin-pets'
import { helperPath } from './native/desktop-helper'
import { AppController } from './controller'
import { openDatabase } from './db'
import { Logger } from './logger'
import { builtinPetsDir, dataPathsFor, ensureDataDirs, resolveDataRoot } from './paths'
import { WallpaperService } from './services/wallpaper-service'
import { applyPendingRestore } from './services/backup-service'
import { handleAssetProtocol, registerAssetScheme } from './protocol'
import { hardenSession, hardenWebContents } from './security'
import { PetFiles } from './services/pet-files'
import { PetService } from './services/pet-service'
import { AnimationService } from './services/animation-service'
import { ProcessingService } from './services/processing-service'
import { SettingsService } from './services/settings-service'
import { resolveWorkerRuntime } from './worker/runtime'
import { WorkerClient } from './worker/worker-client'

// ---- before ready: identity, data folder, sandbox, custom scheme ------------------------
app.setName(APP_CONFIG.appName)
if (process.platform === 'win32') app.setAppUserModelId(APP_CONFIG.appId)

const paths = dataPathsFor(
  resolveDataRoot({
    env: process.env,
    platform: process.platform,
    appData: app.getPath('appData'),
    folderName: APP_CONFIG.dataFolderName,
  }),
)
ensureDataDirs(paths)
// Keep Chromium's own profile data inside the same folder, so one folder holds everything.
app.setPath('userData', paths.electron)

const log = new Logger(paths.logs, !app.isPackaged)
process.on('uncaughtException', (err) => log.error('Uncaught exception', err))
process.on('unhandledRejection', (err) => log.error('Unhandled rejection', err))

// Sandbox every renderer. The only exception is when the OS sandbox is explicitly disabled with
// --no-sandbox (required by Chromium when running as root in CI containers); the product never
// passes it, and each window still requests `sandbox: true`.
if (!app.commandLine.hasSwitch('no-sandbox')) app.enableSandbox()
// Automated tests of voice input only (never in the installed app): Chromium's fake microphone,
// optionally playing a WAV file. The app's own microphone rules still apply.
const fakeMic = process.env.MYPET_TEST_FAKE_MIC?.trim()
if (!app.isPackaged && fakeMic) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  if (fakeMic !== '1') app.commandLine.appendSwitch('use-file-for-fake-audio-capture', fakeMic)
}
registerAssetScheme()
hardenWebContents(log)

let controller: AppController | null = null

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => controller?.openApp())
  // The app lives in the tray: closing every window must not quit it.
  app.on('window-all-closed', () => {})
  app.on('before-quit', () => controller?.beginQuit())
  app.on('will-quit', () => controller?.shutdown())
  app.whenReady().then(start, fatal)
}

function start(): void {
  log.info('Starting', { version: app.getVersion(), platform: process.platform, dataDir: paths.root })
  hardenSession(session.defaultSession)
  if (app.isPackaged) Menu.setApplicationMenu(null)

  // A backup the user chose to restore is swapped in before the library is opened (the replaced data is kept).
  let restoredKeptAt: string | null = null
  try {
    restoredKeptAt = applyPendingRestore(paths, log)
  } catch (err) {
    log.error('Could not restore the backup', err)
  }

  let db
  try {
    db = openDatabase(paths, log)
  } catch (err) {
    log.error('Could not open the pet library', err)
    const detail =
      err instanceof DatabaseTooNewError
        ? err.message
        : `The pet library in ${paths.root} could not be opened. Nothing was deleted. ` +
          'Restart your computer and try again; if it keeps happening, see the Help section of the user guide.'
    dialog.showErrorBox(`${APP_CONFIG.appName} cannot start`, detail)
    app.exit(1)
    return
  }
  app.on('will-quit', () => db.close())

  const builtinDir = builtinPetsDir(app.isPackaged, process.resourcesPath, app.getAppPath())
  const builtins = loadBuiltinPets(builtinDir, (dir, err) => log.warn('Skipping invalid sample pet', { dir, err: String(err) }))
  handleAssetProtocol({ builtin: builtinDir, pets: paths.pets, wallpapers: paths.wallpapers }, log)

  const settings = new SettingsService(db)
  const pets = new PetService(db, builtins, new PetFiles(paths.pets))
  pets.seedBuiltins()
  const interrupted = pets.recoverInterrupted()
  if (interrupted) log.warn('Marked interrupted processing jobs as failed', { count: interrupted })

  const runtime = resolveWorkerRuntime({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    platform: process.platform,
    env: process.env,
  })
  const worker = new WorkerClient(runtime, { roots: [paths.pets, join(paths.root, 'speech')], cacheDir: join(paths.root, 'cache') }, log)
  app.on('will-quit', () => worker.dispose())
  const processing = new ProcessingService(pets, worker, log, {
    jobs: (jobs) => controller?.mainWindow.send(IPC_PETS.jobsChanged, jobs),
    pet: (petId) => controller?.petChanged(petId),
  })

  const animations = new AnimationService(pets, processing, log, { pet: (petId) => controller?.petChanged(petId) })
  setTimeout(() => void animations.resumeThumbnails().catch(() => {}), 5000)

  controller = new AppController({
    db,
    paths,
    log,
    settings,
    pets,
    processing,
    animations,
    wallpapers: new WallpaperService(db, paths.wallpapers),
    preload: { app: join(__dirname, '../preload/app.js'), pet: join(__dirname, '../preload/pet.js'), wallpaper: join(__dirname, '../preload/wallpaper.js'), bubble: join(__dirname, '../preload/bubble.js') },
    icons: { window: unpacked(windowIcon), tray: unpacked(process.platform === 'win32' ? trayIconIco : trayIconPng) },
    restoredKeptAt,
    worker,
    helperExe: helperPath(app.isPackaged, process.resourcesPath, app.getAppPath()),
    // Faster pet decisions for development and automated tests; ignored in the installed app.
    timeScale: app.isPackaged ? 1 : Math.min(200, Math.max(1, Number(process.env.MYPET_TIME_SCALE) || 1)),
  })
  controller.start({ hidden: process.argv.includes('--hidden') })
}

/** Icons are unpacked next to the asar archive so the OS can read them directly. */
function unpacked(path: string): string {
  return app.isPackaged ? path.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`) : path
}

function fatal(err: unknown): void {
  log.error('Startup failed', err)
  dialog.showErrorBox(`${APP_CONFIG.appName} cannot start`, String(err instanceof Error ? err.message : err))
  app.exit(1)
}
