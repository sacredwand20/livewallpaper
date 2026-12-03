import config from './app-config.json'

/**
 * Single source of truth for the product name and identifiers.
 * Rename the app by editing app-config.json; the installer config reads the same file.
 */
export interface AppConfig {
  appName: string
  appId: string
  executableName: string
  dataFolderName: string
  assetProtocol: string
  recoveryShortcut: string
  recoveryShortcutLabel: string
  milestone: string
}

export const APP_CONFIG: Readonly<AppConfig> = Object.freeze({ ...config })
