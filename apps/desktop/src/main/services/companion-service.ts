import { randomUUID } from 'node:crypto'
import {
  CHAT_PROVIDER_LABELS,
  CLOUD_PROVIDERS,
  MAX_MEMORY_NOTES,
  PERSONALITY_LABELS,
  type ChatMessage,
  type ChatProvider,
  type ChatReply,
  type CloudProvider,
  type CompanionSettings,
  type CompanionStatus,
  type ConnectionTest,
  type MemoryNote,
  type Personality,
} from '@mypet/shared-types'
import type { ChatRepository, MemoryRepository } from '@mypet/database'
import { ProviderError, type ChatClient } from './chat-providers'
import type { SecretStore } from './secret-store'

export interface CompanionPet {
  id: string
  name: string
  species: string
  breed: string | null
  personality: Personality
  ageNote: string | null
}

export interface CompanionDeps {
  settings: () => CompanionSettings
  updateConsent: (provider: CloudProvider, at: string | null) => void
  secrets: SecretStore
  clients: Record<ChatProvider, ChatClient>
  chats: ChatRepository
  memory: MemoryRepository
  pet: (id: string) => CompanionPet | null
  now?: () => Date
}

const REQUEST_TIMEOUT_MS = 90_000

/** What the pet is told about itself. No tools are offered, and the pet is told it has none. */
export function buildSystemPrompt(pet: CompanionPet, notes: readonly string[]): string {
  const kind = pet.breed ? `${pet.breed} ${pet.species}` : pet.species
  const lines = [
    `You are ${pet.name}, a ${kind} who lives on your person's computer desktop as their companion in the MyPet Desktop app.`,
    `Your personality: ${PERSONALITY_LABELS[pet.personality].label.toLowerCase()} (${PERSONALITY_LABELS[pet.personality].hint.toLowerCase()}).`,
    pet.ageNote ? `Age: ${pet.ageNote}.` : '',
    'Talk like a warm, friendly pet would if it could talk: short replies (one to three sentences), simple words, a little playful. You may mention pet things like naps, treats and toys.',
    'You can only chat. You cannot open files, run programs, browse the web, see the screen, set reminders or change settings, so never claim to have done any of that. If asked, say kindly that you can only chat, and suggest the app’s own Reminders page for reminders.',
    'Be kind and supportive. You are not a doctor, lawyer or therapist: for medical, legal, money or safety worries, gently suggest talking to a real person who can help. If someone may be in danger, encourage them to contact local emergency services.',
    'Never use another animal’s name for yourself, and never pretend to be a human.',
  ]
  if (notes.length) lines.push('Things your person has told you to remember about them:', ...notes.map((n) => `- ${n}`))
  return lines.filter(Boolean).join('\n')
}

/** The optional AI companion chat. Nothing is sent anywhere unless the user set it up and asked. */
export class CompanionService {
  /** Chats kept only for this session when "keep chats" is off. */
  private readonly session = new Map<string, ChatMessage[]>()
  private readonly inFlight = new Map<string, AbortController>()
  private readonly now: () => Date

  constructor(private readonly d: CompanionDeps) {
    this.now = d.now ?? (() => new Date())
  }

  status(): CompanionStatus {
    const s = this.d.settings()
    const secure = this.d.secrets.available()
    const providers = (['anthropic', 'openai', 'ollama'] as const).map((p) =>
      p === 'ollama' ? { provider: p, hasKey: true, consented: true } : { provider: p, hasKey: this.d.secrets.has(p), consented: s.consent[p] !== null },
    )
    const reason = this.notReadyReason(s, secure)
    return { secureStorage: secure, providers, ready: reason === null, notReadyReason: reason }
  }

  private notReadyReason(s: CompanionSettings, secure: boolean): string | null {
    if (!s.enabled) return 'The AI companion is turned off.'
    const p = s.provider
    if (p !== 'ollama') {
      if (!secure) return 'This computer can’t protect saved keys, so online providers can’t be used. Ollama still works.'
      if (!this.d.secrets.has(p)) return `Add your ${CHAT_PROVIDER_LABELS[p]} API key in the companion settings.`
      if (s.consent[p] === null) return `Agree to send chats to ${CHAT_PROVIDER_LABELS[p]} first.`
    }
    if (!s.models[p]) return 'Pick a model in the companion settings.'
    return null
  }

  setKey(provider: CloudProvider, key: string): CompanionStatus {
    this.d.secrets.set(provider, key)
    return this.status()
  }

  deleteKey(provider: CloudProvider): CompanionStatus {
    this.d.secrets.delete(provider)
    return this.status()
  }

  setConsent(provider: CloudProvider, agreed: boolean): CompanionStatus {
    this.d.updateConsent(provider, agreed ? this.now().toISOString() : null)
    return this.status()
  }

  async test(provider: ChatProvider): Promise<ConnectionTest> {
    const key = provider === 'ollama' ? null : this.d.secrets.get(provider)
    if (provider !== 'ollama' && !key) return { ok: false, message: `Add your ${CHAT_PROVIDER_LABELS[provider]} API key first.`, models: [] }
    return this.d.clients[provider].test(key)
  }

  history(petId: string): ChatMessage[] {
    const saved = this.d.chats.recent(petId, 200)
    const session = this.session.get(petId) ?? []
    return [...saved, ...session].slice(-200)
  }

  isBusy(petId: string): boolean {
    return this.inFlight.has(petId)
  }

  cancel(petId: string): void {
    this.inFlight.get(petId)?.abort()
  }

  async send(petId: string, text: string): Promise<ChatReply> {
    const s = this.d.settings()
    const reason = this.notReadyReason(s, this.d.secrets.available())
    if (reason) throw new Error(reason)
    const pet = this.d.pet(petId)
    if (!pet) throw new Error('That pet no longer exists.')
    if (this.inFlight.has(petId)) throw new Error(`${pet.name} is still answering.`)
    const provider = s.provider
    const model = s.models[provider]
    const key = provider === 'ollama' ? null : this.d.secrets.get(provider)
    if (provider !== 'ollama' && !key) throw new Error('The saved key can’t be read on this computer. Add it again.')

    const earlier = s.contextMessages > 0 ? this.history(petId).slice(-s.contextMessages) : []
    const notes = s.useMemory ? this.d.memory.list().map((n) => n.text) : []
    const turns = [...earlier.map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('assistant' as const), text: m.text })), { role: 'user' as const, text }]
    // Providers expect the conversation to start with the person, not the pet.
    while (turns.length && turns[0]?.role !== 'user') turns.shift()

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    this.inFlight.set(petId, controller)
    let replyText: string
    try {
      replyText = await this.d.clients[provider].chat({ key, model, system: buildSystemPrompt(pet, notes), turns, signal: controller.signal })
    } catch (err) {
      throw new Error(err instanceof ProviderError ? err.message : 'Something went wrong. Try again.')
    } finally {
      clearTimeout(timer)
      this.inFlight.delete(petId)
    }
    if (!this.d.pet(petId)) throw new Error('That pet no longer exists.')
    const userAt = this.now().toISOString()
    const user = this.store(s, { petId, role: 'user', text, provider: null, model: null, createdAt: userAt })
    const reply = this.store(s, { petId, role: 'pet', text: replyText, provider, model, createdAt: this.now().toISOString() })
    return { user, pet: reply }
  }

  private store(s: CompanionSettings, m: Omit<ChatMessage, 'id'>): ChatMessage {
    if (s.saveHistory) return this.d.chats.add(m)
    const msg = { id: randomUUID(), ...m }
    const list = this.session.get(m.petId) ?? []
    list.push(msg)
    if (list.length > 200) list.splice(0, list.length - 200)
    this.session.set(m.petId, list)
    return msg
  }

  clearHistory(petId: string | null): void {
    this.d.chats.clear(petId)
    if (petId === null) this.session.clear()
    else this.session.delete(petId)
  }

  /** Turning "keep chats" off also deletes what was kept. */
  historySettingChanged(saveHistory: boolean): void {
    if (!saveHistory) this.d.chats.clear(null)
  }

  petRemoved(petId: string): void {
    this.cancel(petId)
    this.session.delete(petId)
  }

  // ---- memory notes ----

  memoryList(): MemoryNote[] {
    return this.d.memory.list()
  }

  memoryAdd(text: string): MemoryNote {
    if (this.d.memory.count() >= MAX_MEMORY_NOTES) throw new Error(`You can keep up to ${MAX_MEMORY_NOTES} notes. Delete one first.`)
    return this.d.memory.add(text)
  }

  memoryDelete(id: string): void {
    this.d.memory.delete(id)
  }

  memoryClear(): void {
    this.d.memory.clear()
  }

  /** Online providers the user has agreed to (for the status line in Settings). */
  consentedProviders(): CloudProvider[] {
    const s = this.d.settings()
    return CLOUD_PROVIDERS.filter((p) => s.consent[p] !== null)
  }
}
