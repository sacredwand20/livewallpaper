import { app, ipcMain, safeStorage, type WebContents } from 'electron'
import { z } from 'zod'
import { ApiKeySchema, BooleanSchema, CHAT_PROVIDERS, ChatSendSchema, IPC_COMPANION as C, MemoryTextSchema, UuidSchema } from '@mypet/shared-types'
import { trusted } from './ipc'
import type { CompanionService } from './services/companion-service'
import type { SecretCipher } from './services/secret-store'

const Cloud = z.enum(['anthropic', 'openai'])

/** The companion chat is reachable from the app page only; every argument is validated. */
export function registerCompanionIpc(svc: CompanionService, isAppWindow: (wc: WebContents) => boolean, onReply: (petId: string) => void): void {
  const handle = <T>(channel: string, fn: (...args: unknown[]) => T): void => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event, 'app', isAppWindow)) throw new Error('Request refused.')
      return fn(...args)
    })
  }
  handle(C.status, () => svc.status())
  handle(C.setKey, (provider, key) => svc.setKey(Cloud.parse(provider), ApiKeySchema.parse(key)))
  handle(C.deleteKey, (provider) => svc.deleteKey(Cloud.parse(provider)))
  handle(C.setConsent, (provider, agreed) => svc.setConsent(Cloud.parse(provider), BooleanSchema.parse(agreed)))
  handle(C.test, (provider) => svc.test(z.enum(CHAT_PROVIDERS).parse(provider)))
  handle(C.history, (petId) => svc.history(UuidSchema.parse(petId)))
  handle(C.send, async (input) => {
    const { petId, text } = ChatSendSchema.parse(input)
    const reply = await svc.send(petId, text)
    onReply(petId)
    return reply
  })
  handle(C.cancel, (petId) => svc.cancel(UuidSchema.parse(petId)))
  handle(C.clearHistory, (petId) => svc.clearHistory(petId === null ? null : UuidSchema.parse(petId)))
  handle(C.memoryList, () => svc.memoryList())
  handle(C.memoryAdd, (text) => svc.memoryAdd(MemoryTextSchema.parse(text)))
  handle(C.memoryDelete, (id) => svc.memoryDelete(UuidSchema.parse(id)))
  handle(C.memoryClear, () => svc.memoryClear())
}

/**
 * Electron's safeStorage: Windows DPAPI, macOS Keychain, or a Linux keyring. On Linux without a
 * keyring Electron falls back to a fixed built-in key ("basic_text"), which isn't real protection,
 * so keys aren't saved there.
 */
export const electronCipher: SecretCipher = {
  available: () => {
    if (!safeStorage.isEncryptionAvailable()) return false
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false
    return true
  },
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (data) => safeStorage.decryptString(data),
}

/**
 * Automated tests only (never in an installed app): a stand-in for the OS key protection and
 * stand-in provider addresses, so the key and consent steps can run against a fake local server.
 */
export function testChatOverrides(): { cipher: SecretCipher; anthropicUrl: string; openaiUrl: string } | null {
  if (app.isPackaged || process.env.MYPET_TEST_CHAT !== '1') return null
  const local = (v: string | undefined): string => {
    if (!v || !/^http:\/\/127\.0\.0\.1:\d+$/.test(v)) throw new Error('Test chat URLs must be http://127.0.0.1:<port>')
    return v
  }
  return {
    cipher: {
      available: () => true,
      encrypt: (plain) => Buffer.from(`test:${Buffer.from(plain).toString('base64')}`),
      decrypt: (data) => Buffer.from(data.toString().replace(/^test:/, ''), 'base64').toString(),
    },
    anthropicUrl: local(process.env.MYPET_TEST_ANTHROPIC_URL),
    openaiUrl: local(process.env.MYPET_TEST_OPENAI_URL),
  }
}
