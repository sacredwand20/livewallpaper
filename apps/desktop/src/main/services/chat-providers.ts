import Anthropic from '@anthropic-ai/sdk'
import type { ChatProvider, ConnectionTest } from '@mypet/shared-types'

/**
 * The three chat providers. Every request is text in, text out: no tools, files, web access
 * or images are offered to any model. Keys are passed in per call and never logged.
 */

export interface ChatTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface ChatRequest {
  key: string | null
  model: string
  system: string
  turns: ChatTurn[]
  signal: AbortSignal
}

export type FetchFn = typeof fetch

/** A failure with a message that is safe to show (no key, no request body). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'rate' | 'model' | 'network' | 'refused' | 'cancelled' | 'other',
  ) {
    super(message)
  }
}

export interface ChatClient {
  test(key: string | null): Promise<ConnectionTest>
  chat(req: ChatRequest): Promise<string>
}

const REPLY_TOKENS = 2000
const TEST_TIMEOUT_MS = 15_000

export const ANTHROPIC_URL = 'https://api.anthropic.com'
export const OPENAI_URL = 'https://api.openai.com'

/** Claude models that accept the server-side fallback on a declined request. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'])
/** Models whose effort setting is supported; "low" keeps short chats quick and cheap. */
const EFFORT_PREFIXES = ['claude-opus-5', 'claude-sonnet-5', 'claude-haiku-5', 'claude-fable-5', 'claude-opus-4-7', 'claude-opus-4-8']

function statusError(status: number | undefined, provider: string): ProviderError {
  if (status === 401 || status === 403) return new ProviderError(`${provider} didn’t accept the key. Check it and save it again.`, 'auth')
  if (status === 429) return new ProviderError(`${provider} is busy or your account has reached a limit. Try again in a little while.`, 'rate')
  if (status === 404) return new ProviderError(`${provider} doesn’t know that model. Pick another one.`, 'model')
  if (status === 400) return new ProviderError(`${provider} couldn’t take that request. Try another model.`, 'model')
  if (status !== undefined && status >= 500) return new ProviderError(`${provider} had a problem on its side. Try again later.`, 'other')
  return new ProviderError(`Something went wrong talking to ${provider}.`, 'other')
}

function timeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms)
}

// ---- Anthropic (official SDK) -----------------------------------------------------------------

export class AnthropicClient implements ChatClient {
  constructor(
    private readonly baseURL = ANTHROPIC_URL,
    private readonly fetchFn?: FetchFn,
  ) {}

  private client(key: string | null): Anthropic {
    if (!key) throw new ProviderError('Add your Anthropic API key first.', 'auth')
    // Only the key given here: never a key or base URL from environment variables.
    return new Anthropic({ apiKey: key, authToken: null, baseURL: this.baseURL, maxRetries: 1, timeout: 60_000, ...(this.fetchFn ? { fetch: this.fetchFn } : {}) })
  }

  private wrap(err: unknown): ProviderError {
    if (err instanceof ProviderError) return err
    if (err instanceof Anthropic.APIUserAbortError) return new ProviderError('Stopped.', 'cancelled')
    if (err instanceof Anthropic.APIConnectionError) return new ProviderError('Couldn’t reach Anthropic. Check your internet connection.', 'network')
    if (err instanceof Anthropic.APIError) return statusError(err.status, 'Anthropic')
    return new ProviderError('Something went wrong talking to Anthropic.', 'other')
  }

  async test(key: string | null): Promise<ConnectionTest> {
    try {
      // Listing models checks the key without using any tokens.
      const models: string[] = []
      for await (const m of this.client(key).models.list({ limit: 100 }, { signal: timeoutSignal(TEST_TIMEOUT_MS) })) {
        models.push(m.id)
        if (models.length >= 100) break
      }
      return { ok: true, message: 'Connected to Anthropic.', models }
    } catch (err) {
      return { ok: false, message: this.wrap(err).message, models: [] }
    }
  }

  async chat(req: ChatRequest): Promise<string> {
    try {
      const fallback = FALLBACK_MODELS.has(req.model)
      const response = await this.client(req.key).beta.messages.create(
        {
          model: req.model,
          max_tokens: REPLY_TOKENS,
          system: req.system,
          messages: req.turns.map((t) => ({ role: t.role, content: t.text })),
          ...(EFFORT_PREFIXES.some((p) => req.model.startsWith(p)) ? { output_config: { effort: 'low' as const } } : {}),
          // If the model declines, let Anthropic retry on a suitable model within the same call.
          ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        },
        { signal: req.signal },
      )
      if (response.stop_reason === 'refusal') throw new ProviderError('The model declined to answer that one.', 'refused')
      const text = response.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('')
        .trim()
      if (!text) throw new ProviderError('The model sent back an empty reply.', 'other')
      return text
    } catch (err) {
      throw this.wrap(err)
    }
  }
}

// ---- OpenAI (plain HTTPS) ---------------------------------------------------------------------

async function fetchJson(fetchFn: FetchFn, url: string, init: RequestInit, provider: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetchFn(url, init)
  } catch (err) {
    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      throw new ProviderError(err.name === 'TimeoutError' ? `${provider} took too long to answer.` : 'Stopped.', err.name === 'TimeoutError' ? 'network' : 'cancelled')
    }
    throw new ProviderError(provider === 'Ollama' ? 'Couldn’t reach Ollama. Is it running on this computer?' : `Couldn’t reach ${provider}. Check your internet connection.`, 'network')
  }
  if (!res.ok) {
    // The body isn't read: it could echo the request.
    throw statusError(res.status, provider)
  }
  try {
    return await res.json()
  } catch {
    throw new ProviderError(`${provider} sent back something unexpected.`, 'other')
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

export class OpenAIClient implements ChatClient {
  constructor(
    private readonly baseURL = OPENAI_URL,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private headers(key: string | null): Record<string, string> {
    if (!key) throw new ProviderError('Add your OpenAI API key first.', 'auth')
    return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  }

  async test(key: string | null): Promise<ConnectionTest> {
    try {
      const body = await fetchJson(this.fetchFn, `${this.baseURL}/v1/models`, { headers: this.headers(key), signal: timeoutSignal(TEST_TIMEOUT_MS) }, 'OpenAI')
      const data = isObj(body) && Array.isArray(body.data) ? body.data : []
      const models = data
        .filter(isObj)
        .map((m) => ({ id: typeof m.id === 'string' ? m.id : '', created: typeof m.created === 'number' ? m.created : 0 }))
        .filter((m) => m.id && /^(gpt|o\d|chatgpt)/i.test(m.id) && !/(audio|realtime|transcribe|tts|image|embedding|search|moderation)/i.test(m.id))
        .sort((a, b) => b.created - a.created)
        .map((m) => m.id)
      return { ok: true, message: 'Connected to OpenAI.', models }
    } catch (err) {
      return { ok: false, message: err instanceof ProviderError ? err.message : 'Something went wrong talking to OpenAI.', models: [] }
    }
  }

  async chat(req: ChatRequest): Promise<string> {
    if (!req.model) throw new ProviderError('Pick an OpenAI model first.', 'model')
    const body = await fetchJson(
      this.fetchFn,
      `${this.baseURL}/v1/chat/completions`,
      {
        method: 'POST',
        headers: this.headers(req.key),
        body: JSON.stringify({
          model: req.model,
          max_completion_tokens: REPLY_TOKENS,
          messages: [{ role: 'system', content: req.system }, ...req.turns.map((t) => ({ role: t.role, content: t.text }))],
        }),
        signal: req.signal,
      },
      'OpenAI',
    )
    const choice = isObj(body) && Array.isArray(body.choices) && isObj(body.choices[0]) ? body.choices[0] : null
    const message = choice && isObj(choice.message) ? choice.message : null
    if (message && typeof message.refusal === 'string' && message.refusal) throw new ProviderError('The model declined to answer that one.', 'refused')
    const text = message && typeof message.content === 'string' ? message.content.trim() : ''
    if (!text) throw new ProviderError('The model sent back an empty reply.', 'other')
    return text
  }
}

// ---- Ollama (on this computer) ----------------------------------------------------------------

export class OllamaClient implements ChatClient {
  constructor(
    private readonly baseURL: () => string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  private url(p: string): string {
    return `${this.baseURL().replace(/\/+$/, '')}${p}`
  }

  async test(): Promise<ConnectionTest> {
    try {
      const body = await fetchJson(this.fetchFn, this.url('/api/tags'), { signal: timeoutSignal(TEST_TIMEOUT_MS) }, 'Ollama')
      const list = isObj(body) && Array.isArray(body.models) ? body.models : []
      const models = list.filter(isObj).flatMap((m) => (typeof m.name === 'string' ? [m.name] : []))
      return {
        ok: true,
        message: models.length ? 'Connected to Ollama.' : 'Ollama is running but has no models yet. Download one in Ollama first (for example: ollama pull llama3.2).',
        models,
      }
    } catch (err) {
      return { ok: false, message: err instanceof ProviderError ? err.message : 'Couldn’t reach Ollama.', models: [] }
    }
  }

  async chat(req: ChatRequest): Promise<string> {
    if (!req.model) throw new ProviderError('Pick an Ollama model first.', 'model')
    const body = await fetchJson(
      this.fetchFn,
      this.url('/api/chat'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: req.model,
          stream: false,
          messages: [{ role: 'system', content: req.system }, ...req.turns.map((t) => ({ role: t.role, content: t.text }))],
        }),
        signal: req.signal,
      },
      'Ollama',
    )
    const message = isObj(body) && isObj(body.message) ? body.message : null
    const text = message && typeof message.content === 'string' ? message.content.trim() : ''
    if (!text) throw new ProviderError('The model sent back an empty reply.', 'other')
    return text
  }
}

export function providerLabel(p: ChatProvider): string {
  return p === 'anthropic' ? 'Anthropic' : p === 'openai' ? 'OpenAI' : 'Ollama'
}
