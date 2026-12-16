import { expect, test, type ElectronApplication } from '@playwright/test'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { launch, mainPage, shotDir, waitForPetVisible } from './helpers'

/**
 * The AI companion chat against stand-in servers on this machine: Ollama (no key, nothing leaves
 * the computer) and Anthropic's API (key saved, then the user's agreement, then the chat). No real
 * provider is contacted.
 */
let dataDir: string
let app: ElectronApplication | null = null
const servers: Server[] = []

interface Hit {
  method: string
  url: string
  headers: IncomingMessage['headers']
  body: Record<string, unknown> | null
}

async function fakeServer(route: (hit: Hit) => unknown): Promise<{ url: string; hits: Hit[] }> {
  const hits: Hit[] = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const hit = { method: req.method ?? 'GET', url: req.url ?? '/', headers: req.headers, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null }
      hits.push(hit)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(route(hit)))
    })
  })
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, hits }
}

const lastUserText = (body: Record<string, unknown> | null): string => {
  const msgs = (body?.messages ?? []) as { role: string; content: string }[]
  return [...msgs].reverse().find((m) => m.role === 'user')?.content ?? ''
}

test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'mypet-e2e-'))
})
test.afterEach(async ({}, testInfo) => {
  await app?.close().catch(() => undefined)
  app = null
  for (const s of servers.splice(0)) s.close()
  const log = join(dataDir, 'logs', 'main.log')
  if (testInfo.status !== testInfo.expectedStatus && existsSync(log)) {
    await testInfo.attach('main.log', { body: readFileSync(log, 'utf8'), contentType: 'text/plain' })
  }
  rmSync(dataDir, { recursive: true, force: true })
})

test('AI companion: chat locally with Ollama, then with an online provider only after a key and agreement', async () => {
  const ollama = await fakeServer((hit) =>
    hit.url === '/api/tags' ? { models: [{ name: 'tiny-pet:latest' }] } : { message: { role: 'assistant', content: `Meow! You said: ${lastUserText(hit.body)}` } },
  )
  const anthropic = await fakeServer((hit) =>
    hit.url.startsWith('/v1/models')
      ? { data: [{ type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: 'a', last_id: 'a' }
      : {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [{ type: 'text', text: `Purr. ${lastUserText(hit.body)}` }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
  )
  app = await launch(dataDir, { MYPET_TEST_CHAT: '1', MYPET_TEST_ANTHROPIC_URL: anthropic.url, MYPET_TEST_OPENAI_URL: 'http://127.0.0.1:9' })
  const page = await mainPage(app)
  await page.getByRole('button', { name: 'Try the sample pet' }).click()
  await waitForPetVisible(app)

  await page.getByRole('button', { name: 'AI Companion' }).click()
  await expect(page.getByRole('heading', { name: 'AI Companion', level: 1 })).toBeVisible()
  const onSwitch = page.getByRole('switch', { name: 'Turn on the AI companion' })
  await expect(onSwitch).not.toBeChecked()
  await onSwitch.click()

  // Ollama is the default. Point it at the stand-in server and test the connection: its model is picked.
  await expect(page.getByTestId('chat-not-ready')).toHaveText('Pick a model in the companion settings.')
  await page.getByLabel('Ollama address').fill('http://192.168.1.20:11434')
  await page.getByLabel('Ollama address').blur()
  await expect(page.getByRole('alert').filter({ hasText: 'Use an address on this computer' })).toHaveText('Use an address on this computer, like http://127.0.0.1:11434')
  await page.getByLabel('Ollama address').fill(ollama.url)
  await page.getByLabel('Ollama address').blur()
  await page.getByRole('button', { name: 'Test connection' }).click()
  await expect(page.getByTestId('chat-test-result')).toHaveText('Connected to Ollama. 1 model available.')
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('tiny-pet:latest')
  await expect(page.getByTestId('chat-not-ready')).toHaveCount(0)

  // A note to remember, then a chat.
  await page.getByLabel('New note').fill('I like rainy days')
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText('I like rainy days')

  const chat = page.getByRole('list', { name: 'Chat with Chelsea (sample)' })
  await page.getByLabel('Your message').fill('hello there')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(chat).toContainText('Meow! You said: hello there')
  const sent = ollama.hits.find((h) => h.url === '/api/chat')!
  const msgs = sent.body!.messages as { role: string; content: string }[]
  expect(msgs[0]!.role).toBe('system')
  expect(msgs[0]!.content).toContain('You are Chelsea (sample)')
  expect(msgs[0]!.content).toContain('I like rainy days')
  expect(sent.body!.tools).toBeUndefined()
  expect(sent.headers.authorization).toBeUndefined()

  // The chat is kept: leaving the page and coming back shows it.
  await page.getByRole('button', { name: 'Home' }).click()
  await page.getByRole('button', { name: 'AI Companion' }).click()
  await expect(chat).toContainText('hello there')

  // Anthropic: nothing can be sent until a key is saved and the user agrees.
  await page.getByRole('radio', { name: 'Anthropic (Claude)' }).click()
  await expect(page.getByTestId('chat-not-ready')).toHaveText('Add your Anthropic (Claude) API key in the companion settings.')
  await expect(page.getByLabel('Your message')).toBeDisabled()
  await page.getByLabel('Anthropic (Claude) API key').fill('sk-ant-test-key-123456')
  await page.getByRole('button', { name: 'Save key' }).click()
  await expect(page.getByText('Key saved', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Anthropic (Claude) API key')).toHaveCount(0)
  await expect(page.getByTestId('chat-not-ready')).toHaveText('Agree to send chats to Anthropic (Claude) first.')
  expect(anthropic.hits).toHaveLength(0)

  await page.getByRole('button', { name: 'Test connection' }).click()
  await expect(page.getByTestId('chat-test-result')).toHaveText('Connected to Anthropic. 1 model available.')
  // The connection test only lists models: no chat was sent.
  expect(anthropic.hits.every((h) => h.method === 'GET')).toBe(true)

  await page.getByRole('button', { name: 'Review what’s sent and agree' }).click()
  const dialog = page.getByRole('dialog', { name: 'Send chats to Anthropic (Claude)?' })
  await expect(dialog).toContainText('Never sent: your photos and videos')
  await dialog.getByRole('button', { name: 'I agree' }).click()
  await expect(page.getByText('You agreed to send chats to Anthropic (Claude)')).toBeVisible()

  await page.getByLabel('Your message').fill('how are you')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(chat).toContainText('Purr. how are you')
  const post = anthropic.hits.find((h) => h.method === 'POST')!
  expect(post.url).toBe('/v1/messages')
  expect(post.headers.authorization === 'Bearer sk-ant-test-key-123456' || post.headers['x-api-key'] === 'sk-ant-test-key-123456').toBe(true)
  expect(post.body!.model).toBe('claude-opus-5-5')
  expect(post.body!.tools).toBeUndefined()
  // Earlier messages go along so the pet follows the chat.
  expect((post.body!.messages as unknown[]).length).toBe(3)
  if (shotDir) await page.screenshot({ path: join(shotDir, 'companion.png'), fullPage: true })

  // The key never comes back to the page, and the log doesn't contain it.
  expect(await page.content()).not.toContain('sk-ant-test-key-123456')
  expect(readFileSync(join(dataDir, 'logs', 'main.log'), 'utf8')).not.toContain('sk-ant-test-key-123456')

  // Withdrawing the agreement stops sending again.
  await page.getByRole('button', { name: 'Withdraw' }).click()
  await expect(page.getByTestId('chat-not-ready')).toHaveText('Agree to send chats to Anthropic (Claude) first.')

  // Deleting the chat.
  await page.getByRole('button', { name: 'Delete this chat' }).click()
  await page.getByRole('dialog', { name: 'Delete this chat?' }).getByRole('button', { name: 'Delete chat' }).click()
  await expect(chat).toContainText('No messages yet')
})
