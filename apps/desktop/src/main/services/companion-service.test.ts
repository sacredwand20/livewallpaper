import Database from 'better-sqlite3'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChatRepository, configureConnection, MemoryRepository, migrate, PetRepository } from '@mypet/database'
import { DEFAULT_COMPANION_SETTINGS, isLoopbackHttpUrl, SettingsPatchSchema, type CompanionSettings } from '@mypet/shared-types'
import { AnthropicClient, OllamaClient, OpenAIClient, type ChatClient, type ChatRequest, type FetchFn } from './chat-providers'
import { buildSystemPrompt, CompanionService } from './companion-service'
import { SecretStore, type SecretCipher } from './secret-store'

const PET = '11111111-1111-4111-8111-111111111111'
const KEY = 'sk-test-0123456789abcdef'

// ---- a fake HTTP server, as a fetch function ---------------------------------------------------

interface Seen {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
}

function fakeFetch(respond: (req: Seen) => { status: number; body: unknown }): { fetch: FetchFn; seen: Seen[] } {
  const seen: Seen[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const headers: Record<string, string> = {}
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v))
    const req = { url, method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
    seen.push(req)
    const r = respond(req)
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } })
  }) as FetchFn
  return { fetch: fn, seen }
}

const anthropicReply = (text: string, stop = 'end_turn') => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
  stop_reason: stop,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
})

describe('chat providers (fake server)', () => {
  it('Anthropic: sends the key, system prompt and turns with no tools, and reads only the text', async () => {
    const { fetch, seen } = fakeFetch(() => ({ status: 200, body: anthropicReply('Purr. Hello!') }))
    const client = new AnthropicClient('http://127.0.0.1:9', fetch)
    const text = await client.chat({ key: KEY, model: 'claude-opus-5-5', system: 'You are Chelsea.', turns: [{ role: 'user', text: 'hi' }], signal: new AbortController().signal })
    expect(text).toBe('Purr. Hello!')
    const req = seen[0]!
    expect(req.url).toBe('http://127.0.0.1:9/v1/messages')
    expect(req.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01')
    // The SDK sends the key as a bearer token (current API version) or x-api-key (older ones).
    expect(req.headers.authorization === `Bearer ${KEY}` || req.headers['x-api-key'] === KEY).toBe(true)
    const body = req.body as Record<string, unknown>
    expect(body.system).toBe('You are Chelsea.')
    expect(body.messages).toEqual([{ role: 'user', content: 'hi' }])
    expect(body.tools).toBeUndefined()
    expect(body.output_config).toEqual({ effort: 'low' })
    expect(body.fallbacks).toBe('default')
  })

  it('Anthropic: a declined request and a refused key give plain messages', async () => {
    const refused = new AnthropicClient('http://127.0.0.1:9', fakeFetch(() => ({ status: 200, body: anthropicReply('', 'refusal') })).fetch)
    await expect(refused.chat({ key: KEY, model: 'claude-opus-5-5', system: '', turns: [{ role: 'user', text: 'x' }], signal: new AbortController().signal })).rejects.toThrow(
      'The model declined to answer that one.',
    )
    const bad = new AnthropicClient('http://127.0.0.1:9', fakeFetch(() => ({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } })).fetch)
    const test = await bad.test(KEY)
    expect(test.ok).toBe(false)
    expect(test.message).toBe('Anthropic didn’t accept the key. Check it and save it again.')
    expect(test.message).not.toContain(KEY)
  })

  it('Anthropic: the connection test lists models without sending a chat', async () => {
    const { fetch, seen } = fakeFetch(() => ({
      status: 200,
      body: { data: [{ type: 'model', id: 'claude-opus-5-5', display_name: 'Opus', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: 'a', last_id: 'a' },
    }))
    const r = await new AnthropicClient('http://127.0.0.1:9', fetch).test(KEY)
    expect(r).toEqual({ ok: true, message: 'Connected to Anthropic.', models: ['claude-opus-5-5'] })
    expect(seen.every((s) => s.method === 'GET' && s.url.includes('/v1/models'))).toBe(true)
  })

  it('OpenAI: bearer key, system message first, chat models listed newest first', async () => {
    const { fetch, seen } = fakeFetch((req) =>
      req.url.endsWith('/v1/models')
        ? { status: 200, body: { data: [{ id: 'gpt-old', created: 1 }, { id: 'text-embedding-3', created: 9 }, { id: 'gpt-new', created: 5 }] } }
        : { status: 200, body: { choices: [{ message: { role: 'assistant', content: ' Woof! ' } }] } },
    )
    const client = new OpenAIClient('http://127.0.0.1:9', fetch)
    expect((await client.test(KEY)).models).toEqual(['gpt-new', 'gpt-old'])
    expect(await client.chat({ key: KEY, model: 'gpt-new', system: 'S', turns: [{ role: 'user', text: 'hi' }], signal: new AbortController().signal })).toBe('Woof!')
    expect(seen[1]!.headers.authorization).toBe(`Bearer ${KEY}`)
    expect((seen[1]!.body as { messages: unknown[]; tools?: unknown }).messages[0]).toEqual({ role: 'system', content: 'S' })
    expect((seen[1]!.body as { tools?: unknown }).tools).toBeUndefined()
  })

  it('Ollama: lists local models and chats without a key', async () => {
    const { fetch, seen } = fakeFetch((req) =>
      req.url.endsWith('/api/tags') ? { status: 200, body: { models: [{ name: 'llama3.2:latest' }] } } : { status: 200, body: { message: { role: 'assistant', content: 'Meow.' } } },
    )
    const client = new OllamaClient(() => 'http://127.0.0.1:11434/', fetch)
    expect((await client.test()).models).toEqual(['llama3.2:latest'])
    expect(await client.chat({ key: null, model: 'llama3.2:latest', system: 'S', turns: [{ role: 'user', text: 'hi' }], signal: new AbortController().signal })).toBe('Meow.')
    expect(seen[1]!.url).toBe('http://127.0.0.1:11434/api/chat')
    expect(seen[1]!.headers.authorization).toBeUndefined()
    expect((seen[1]!.body as { stream: boolean }).stream).toBe(false)
  })

  it('only addresses on this computer are accepted for Ollama', () => {
    expect(isLoopbackHttpUrl('http://127.0.0.1:11434')).toBe(true)
    expect(isLoopbackHttpUrl('http://localhost:11434/')).toBe(true)
    expect(isLoopbackHttpUrl('http://192.168.1.5:11434')).toBe(false)
    expect(isLoopbackHttpUrl('http://example.com')).toBe(false)
    expect(isLoopbackHttpUrl('http://127.0.0.1:11434/api?x=1')).toBe(false)
    expect(isLoopbackHttpUrl('file:///etc/passwd')).toBe(false)
    expect(SettingsPatchSchema.safeParse({ companion: { ollamaUrl: 'http://10.0.0.1:11434' } }).success).toBe(false)
  })
})

// ---- the service ---------------------------------------------------------------------------------

const fakeCipher = (available = true): SecretCipher => ({
  available: () => available,
  encrypt: (s) => Buffer.from(s.split('').reverse().join('')),
  decrypt: (b) => b.toString().split('').reverse().join(''),
})

class RecordingClient implements ChatClient {
  requests: ChatRequest[] = []
  reply = 'Hello from your pet.'
  async test() {
    return { ok: true, message: 'ok', models: ['m'] }
  }
  async chat(req: ChatRequest) {
    this.requests.push(req)
    return this.reply
  }
}

let dir: string
let db: Database.Database
let settings: CompanionSettings
let clients: Record<'anthropic' | 'openai' | 'ollama', RecordingClient>
let secrets: SecretStore
let svc: CompanionService
let petExists: boolean

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-chat-'))
  db = new Database(join(dir, 'db.sqlite'))
  configureConnection(db)
  migrate(db)
  new PetRepository(db).insert({ id: PET, name: 'Chelsea', species: 'cat', origin: 'user' })
  settings = { ...DEFAULT_COMPANION_SETTINGS, enabled: true, provider: 'ollama', models: { anthropic: 'claude-opus-5-5', openai: 'gpt-x', ollama: 'llama3.2' } }
  clients = { anthropic: new RecordingClient(), openai: new RecordingClient(), ollama: new RecordingClient() }
  secrets = new SecretStore(join(dir, 'secrets'), fakeCipher())
  petExists = true
  svc = new CompanionService({
    settings: () => settings,
    updateConsent: (p, at) => (settings = { ...settings, consent: { ...settings.consent, [p]: at } }),
    secrets,
    clients,
    chats: new ChatRepository(db),
    memory: new MemoryRepository(db),
    pet: (id) => (id === PET && petExists ? { id, name: 'Chelsea', species: 'cat', breed: null, personality: 'curious', ageNote: '3 years' } : null),
    now: () => new Date('2026-12-16T10:00:00Z'),
  })
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('CompanionService', () => {
  it('sends nothing while turned off', async () => {
    settings = { ...settings, enabled: false }
    await expect(svc.send(PET, 'hi')).rejects.toThrow('The AI companion is turned off.')
    expect(clients.ollama.requests).toHaveLength(0)
  })

  it('an online provider needs a saved key and the user’s agreement before anything is sent', async () => {
    settings = { ...settings, provider: 'anthropic' }
    await expect(svc.send(PET, 'hi')).rejects.toThrow('Add your Anthropic (Claude) API key')
    svc.setKey('anthropic', KEY)
    await expect(svc.send(PET, 'hi')).rejects.toThrow('Agree to send chats to Anthropic (Claude) first.')
    expect(clients.anthropic.requests).toHaveLength(0)
    svc.setConsent('anthropic', true)
    expect(settings.consent.anthropic).toBe('2026-12-16T10:00:00.000Z')
    await svc.send(PET, 'hi')
    expect(clients.anthropic.requests[0]!.key).toBe(KEY)
    svc.setConsent('anthropic', false)
    await expect(svc.send(PET, 'again')).rejects.toThrow('Agree to send')
  })

  it('keys are stored encrypted, never in plain text, and not at all without OS protection', () => {
    svc.setKey('openai', KEY)
    const raw = readFileSync(join(dir, 'secrets', 'openai.key')).toString()
    expect(raw).not.toContain(KEY)
    expect(secrets.get('openai')).toBe(KEY)
    expect(svc.status().providers.find((p) => p.provider === 'openai')!.hasKey).toBe(true)
    svc.deleteKey('openai')
    expect(secrets.has('openai')).toBe(false)

    const plain = new SecretStore(join(dir, 'other'), fakeCipher(false))
    expect(() => plain.set('openai', KEY)).toThrow('can’t protect saved keys')
    expect(plain.has('openai')).toBe(false)
  })

  it('keeps history, sends recent context and memory notes, and tells the pet it has no tools', async () => {
    new MemoryRepository(db).add('I am learning Spanish')
    settings = { ...settings, contextMessages: 2 }
    await svc.send(PET, 'one')
    await svc.send(PET, 'two')
    const last = await svc.send(PET, 'three')
    expect(last.pet.text).toBe('Hello from your pet.')
    expect(last.pet.provider).toBe('ollama')
    const req = clients.ollama.requests[2]!
    // Two earlier messages (one user, one pet) trimmed to start with the user, then the new one.
    expect(req.turns.map((t) => t.role)).toEqual(['user', 'assistant', 'user'])
    expect(req.turns.at(-1)!.text).toBe('three')
    expect(req.system).toContain('You are Chelsea, a cat')
    expect(req.system).toContain('I am learning Spanish')
    expect(req.system).toContain('You can only chat')
    expect(svc.history(PET)).toHaveLength(6)

    settings = { ...settings, useMemory: false }
    await svc.send(PET, 'four')
    expect(clients.ollama.requests[3]!.system).not.toContain('Spanish')
  })

  it('with "keep chats" off, nothing is written to the database and turning it off deletes saved chats', async () => {
    await svc.send(PET, 'saved')
    expect(new ChatRepository(db).recent(PET, 50)).toHaveLength(2)
    settings = { ...settings, saveHistory: false }
    svc.historySettingChanged(false)
    expect(new ChatRepository(db).recent(PET, 50)).toHaveLength(0)
    await svc.send(PET, 'session only')
    expect(new ChatRepository(db).recent(PET, 50)).toHaveLength(0)
    expect(svc.history(PET).map((m) => m.text)).toEqual(['session only', 'Hello from your pet.'])
    svc.clearHistory(PET)
    expect(svc.history(PET)).toHaveLength(0)
  })

  it('a failed reply saves nothing and the message is safe to show', async () => {
    clients.ollama.chat = async () => {
      throw new Error('ECONNREFUSED 127.0.0.1 with secret details')
    }
    await expect(svc.send(PET, 'hi')).rejects.toThrow('Something went wrong. Try again.')
    expect(svc.history(PET)).toHaveLength(0)
  })

  it('memory notes are limited and can be cleared', () => {
    for (let i = 0; i < 30; i++) svc.memoryAdd(`note ${i}`)
    expect(() => svc.memoryAdd('one too many')).toThrow('up to 30 notes')
    svc.memoryClear()
    expect(svc.memoryList()).toHaveLength(0)
  })

  it('the system prompt names the pet’s own identity', () => {
    const p = buildSystemPrompt({ id: PET, name: 'Biscuit', species: 'dog', breed: 'Beagle', personality: 'playful', ageNote: null }, [])
    expect(p).toContain('You are Biscuit, a Beagle dog')
    expect(p).toContain('playful')
    expect(p).not.toContain('remember about them')
  })
})
