import { mkdirSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

export interface DataPaths {
  /** Everything the app stores for the user lives under this folder. */
  root: string
  dbFile: string
  pets: string
  logs: string
  backups: string
  /** Copies of pictures and videos chosen as live wallpapers. */
  wallpapers: string
  /** Chromium/Electron profile data (caches, local storage). */
  electron: string
}

export interface DataRootInput {
  env: Record<string, string | undefined>
  platform: NodeJS.Platform
  /** app.getPath('appData'), used where LOCALAPPDATA does not exist. */
  appData: string
  folderName: string
}

/**
 * Where user data lives:
 *  - MYPET_DATA_DIR if set (tests);
 *  - next to the .exe for the portable Windows build (electron-builder sets PORTABLE_EXECUTABLE_DIR);
 *  - %LOCALAPPDATA%\<folder> on Windows, so pet media never syncs through a roaming profile;
 *  - <appData>/<folder> elsewhere.
 */
export function resolveDataRoot({ env, platform, appData, folderName }: DataRootInput): string {
  const override = env.MYPET_DATA_DIR?.trim()
  if (override) return resolve(override)
  const portable = env.PORTABLE_EXECUTABLE_DIR?.trim()
  if (platform === 'win32' && portable && isAbsolute(portable)) return join(portable, `${folderName}-data`)
  const local = env.LOCALAPPDATA?.trim()
  if (platform === 'win32' && local && isAbsolute(local)) return join(local, folderName)
  return join(appData, folderName)
}

export function dataPathsFor(root: string): DataPaths {
  return {
    root,
    dbFile: join(root, 'db', 'mypet.db'),
    pets: join(root, 'pets'),
    logs: join(root, 'logs'),
    backups: join(root, 'backups'),
    wallpapers: join(root, 'wallpapers'),
    electron: join(root, 'electron'),
  }
}

export function ensureDataDirs(paths: DataPaths): void {
  for (const dir of [join(paths.root, 'db'), paths.pets, paths.logs, paths.backups, paths.wallpapers, paths.electron]) {
    mkdirSync(dir, { recursive: true })
  }
}

/** Folder holding the bundled sample pets. */
export function builtinPetsDir(isPackaged: boolean, resourcesPath: string, appPath: string): string {
  return isPackaged ? join(resourcesPath, 'builtin-pets') : resolve(appPath, '..', '..', 'assets', 'builtin-pets')
}
