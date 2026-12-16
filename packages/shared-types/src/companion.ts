import { z } from 'zod'

// ---- AI companion chat ---------------------------------------------------------------------
//
// Optional and off by default. The pet can chat through a provider the user chooses:
//   - Anthropic or OpenAI with the user's own API key (stored with the operating system's
//     protection, never shown again, never logged), after the user agrees to what is sent.
//   - Ollama running on this computer (no key, nothing leaves the computer).
// The model gets text only: no tools, no files, no commands, no web, no photos.

export const CHAT_PROVIDERS = ['anthropic', 'openai', 'ollama'] as const
export type ChatProvider = (typeof CHAT_PROVIDERS)[number]
export type CloudProvider = Exclude<ChatProvider, 'ollama'>
export const CLOUD_PROVIDERS: readonly CloudProvider[] = ['anthropic', 'openai']

export const CHAT_PROVIDER_LABELS: Record<ChatProvider, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  ollama: 'Ollama (on this computer)',
}

/** Suggested models; the picker also lists what the provider reports once connected. */
export const SUGGESTED_MODELS: Record<ChatProvider, readonly string[]> = {
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: [],
  ollama: [],
}

export const DEFAULT_MODELS: Record<ChatProvider, string> = {
  anthropic: 'claude-opus-5-5',
  openai: '',
  ollama: '',
}

export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434'

export const MAX_CHAT_TEXT = 2000
export const MAX_MEMORY_NOTES = 30
export const MAX_MEMORY_TEXT = 200
/** At most this many earlier messages go with each new one. */
export const MAX_CONTEXT_MESSAGES = 40

/** A model name: letters, digits and the punctuation providers use (":" for Ollama tags, "/" for namespaces). */
export const ModelNameSchema = z
  .string()
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$|^$/)

/** Ollama's address. Only this computer is allowed, so "local" really means local. */
export const OllamaUrlSchema = z
  .string()
  .max(200)
  .refine((v) => isLoopbackHttpUrl(v), 'Use an address on this computer, like http://127.0.0.1:11434')

export function isLoopbackHttpUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username || url.password || url.search || url.hash) return false
  if (url.pathname !== '/' && url.pathname !== '') return false
  return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
}

export const CompanionSettingsSchema = z.object({
  /** Show the chat. Nothing is sent anywhere until a provider is set up and, for online ones, agreed to. */
  enabled: z.boolean(),
  provider: z.enum(CHAT_PROVIDERS),
  models: z.object({ anthropic: ModelNameSchema, openai: ModelNameSchema, ollama: ModelNameSchema }).strict(),
  ollamaUrl: OllamaUrlSchema,
  /** When the user agreed to send chats to each online provider (ISO time), or null. */
  consent: z
    .object({ anthropic: z.iso.datetime({ offset: true }).nullable(), openai: z.iso.datetime({ offset: true }).nullable() })
    .strict(),
  /** Keep chats on this computer between sessions. Off: they're forgotten when the app closes. */
  saveHistory: z.boolean(),
  /** Send the notes in "What your pets know about you" with each chat. */
  useMemory: z.boolean(),
  /** How many earlier messages go with each new one, so the pet follows the conversation. */
  contextMessages: z.number().int().min(0).max(MAX_CONTEXT_MESSAGES),
  /** Read the pet's replies aloud with a voice installed on this computer. */
  speakReplies: z.boolean(),
  /** A voice's name, or empty for the system default. */
  voice: z.string().max(200),
})
export type CompanionSettings = z.infer<typeof CompanionSettingsSchema>

export const DEFAULT_COMPANION_SETTINGS: CompanionSettings = {
  enabled: false,
  provider: 'ollama',
  models: { ...DEFAULT_MODELS },
  ollamaUrl: DEFAULT_OLLAMA_URL,
  consent: { anthropic: null, openai: null },
  saveHistory: true,
  useMemory: true,
  contextMessages: 20,
  speakReplies: false,
  voice: '',
}

/** An API key as typed or pasted: printable, no spaces. Never sent back to the page. */
export const ApiKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(400)
  .regex(/^[\x21-\x7e]+$/, 'That doesn’t look like an API key.')

export interface ChatMessage {
  id: string
  petId: string
  role: 'user' | 'pet'
  text: string
  /** Which provider and model wrote a pet's reply. */
  provider: ChatProvider | null
  model: string | null
  createdAt: string
}

export interface MemoryNote {
  id: string
  text: string
  createdAt: string
}

export interface ProviderStatus {
  provider: ChatProvider
  /** Online providers: a key is saved. Ollama: always true. */
  hasKey: boolean
  /** Online providers: the user agreed to send chats. Ollama: always true. */
  consented: boolean
}

export interface CompanionStatus {
  /** False where the operating system can't protect saved keys (keys can't be saved then). */
  secureStorage: boolean
  providers: ProviderStatus[]
  /** Ready to chat with the chosen provider and model. */
  ready: boolean
  /** Why not, in plain words. */
  notReadyReason: string | null
}

export interface ConnectionTest {
  ok: boolean
  message: string
  /** Models the provider reports (newest first where the provider says). */
  models: string[]
}

export interface ChatReply {
  user: ChatMessage
  pet: ChatMessage
}

export const ChatSendSchema = z
  .object({
    petId: z.uuid(),
    text: z.string().trim().min(1).max(MAX_CHAT_TEXT),
  })
  .strict()
export type ChatSend = z.infer<typeof ChatSendSchema>

export const MemoryTextSchema = z.string().trim().min(1).max(MAX_MEMORY_TEXT)
