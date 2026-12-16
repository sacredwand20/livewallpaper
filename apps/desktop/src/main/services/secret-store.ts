import fs from 'node:fs'
import path from 'node:path'
import type { CloudProvider } from '@mypet/shared-types'

/** The operating system's protection for saved secrets (Electron's safeStorage, or a fake in tests). */
export interface SecretCipher {
  /** True only when the OS protects the data (Windows DPAPI, macOS Keychain, a Linux keyring). */
  available(): boolean
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

/**
 * Saves API keys encrypted with the OS's protection, one file per provider. A key never goes
 * back to a page and is never logged; when the OS can't protect it, it isn't saved at all.
 */
export class SecretStore {
  constructor(
    private readonly dir: string,
    private readonly cipher: SecretCipher,
  ) {}

  available(): boolean {
    try {
      return this.cipher.available()
    } catch {
      return false
    }
  }

  private file(provider: CloudProvider): string {
    return path.join(this.dir, `${provider}.key`)
  }

  has(provider: CloudProvider): boolean {
    return fs.existsSync(this.file(provider))
  }

  set(provider: CloudProvider, key: string): void {
    if (!this.available()) throw new Error('This computer can’t protect saved keys, so the key wasn’t saved.')
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const target = this.file(provider)
    const tmp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(tmp, this.cipher.encrypt(key), { mode: 0o600 })
    fs.renameSync(tmp, target)
  }

  /** The saved key, or null when there's none or it can no longer be read (e.g. another Windows user). */
  get(provider: CloudProvider): string | null {
    if (!this.has(provider) || !this.available()) return null
    try {
      return this.cipher.decrypt(fs.readFileSync(this.file(provider)))
    } catch {
      return null
    }
  }

  delete(provider: CloudProvider): void {
    fs.rmSync(this.file(provider), { force: true })
  }
}
