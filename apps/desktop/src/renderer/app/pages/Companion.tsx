import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { KeyRound, Send, ShieldCheck, Square, Trash2, Volume2 } from 'lucide-react'
import {
  CHAT_PROVIDERS,
  CHAT_PROVIDER_LABELS,
  MAX_CHAT_TEXT,
  MAX_CONTEXT_MESSAGES,
  MAX_MEMORY_NOTES,
  MAX_MEMORY_TEXT,
  SUGGESTED_MODELS,
  type ChatMessage,
  type ChatProvider,
  type CloudProvider,
  type CompanionSettings,
  type CompanionStatus,
  type ConnectionTest,
  type MemoryNote,
} from '@mypet/shared-types'
import { friendlyError, useApp } from '../state'
import { Badge, Button, Card, ConfirmDialog, Field, Modal, SectionTitle, Segmented, Slider, Switch, cx, inputClass } from '../ui'
import { PageHeader } from './Home'
import { MicButton, VoiceInputCard, useSpeechStatus } from '../components/VoiceInput'

const api = window.mypet

const PROVIDER_HINTS: Record<ChatProvider, string> = {
  anthropic: 'Uses your own Anthropic API key. Chats are sent to Anthropic and charged to your Anthropic account.',
  openai: 'Uses your own OpenAI API key. Chats are sent to OpenAI and charged to your OpenAI account.',
  ollama: 'Free and private: the model runs on this computer with Ollama, and nothing leaves it. Needs Ollama installed and a model downloaded.',
}

/** Voices installed on this computer (never online voices, which would send the text away). */
function useLocalVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    const load = (): void => setVoices(window.speechSynthesis.getVoices().filter((v) => v.localService))
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])
  return voices
}

function speak(text: string, voiceName: string, voices: SpeechSynthesisVoice[]): void {
  if (!('speechSynthesis' in window)) return
  const voice = voiceName ? voices.find((v) => v.name === voiceName) : voices.find((v) => v.default) ?? voices[0]
  // Only a voice on this computer may read the reply.
  if (!voice) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  window.speechSynthesis.speak(u)
}

export function CompanionPage() {
  const { settings, updateSettings, guard, pets, route } = useApp()
  const [status, setStatus] = useState<CompanionStatus | null>(null)
  const refresh = useCallback(() => guard(async () => setStatus(await api.companionStatus())), [guard])
  useEffect(() => void refresh(), [refresh, settings?.companion])

  if (!settings) return null
  const c = settings.companion
  const patch = (p: Partial<CompanionSettings>): Promise<void> => updateSettings({ companion: p })

  return (
    <div>
      <PageHeader title="AI Companion" subtitle="Chat with your pet. Optional, off until you turn it on, and you choose where chats go." />
      <Card>
        <Switch
          label="Turn on the AI companion"
          description="Your pet can chat with you through a service you choose. It can only chat: it can’t open files, run programs, browse the web or see your screen."
          checked={c.enabled}
          onChange={(v) => void patch({ enabled: v })}
        />
      </Card>
      {c.enabled && status && (
        <>
          <ChatCard status={status} settings={c} pets={pets} initialPetId={route.petId} />
          <ProviderCard status={status} settings={c} onStatus={setStatus} patch={patch} />
          <VoiceInputCard />
          <MemoryCard settings={c} patch={patch} />
          <PrivacyCard settings={c} patch={patch} />
        </>
      )}
    </div>
  )
}

// ---- chat -------------------------------------------------------------------------------------

function ChatCard({
  status,
  settings,
  pets,
  initialPetId,
}: {
  status: CompanionStatus
  settings: CompanionSettings
  pets: { id: string; name: string; ready: boolean }[]
  initialPetId?: string
}) {
  const { guard, settings: all } = useApp()
  const speech = useSpeechStatus()
  const canSpeak = !!all?.speech.enabled && !!speech?.installed[all.speech.model]
  const [heard, setHeard] = useState(false)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const usable = pets.filter((p) => p.ready)
  const [petId, setPetId] = useState<string>(() => (initialPetId && usable.some((p) => p.id === initialPetId) ? initialPetId : usable[0]?.id ?? ''))
  useEffect(() => {
    if (initialPetId && usable.some((p) => p.id === initialPetId)) setPetId(initialPetId)
  }, [initialPetId, usable])
  const pet = usable.find((p) => p.id === petId) ?? null
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const listRef = useRef<HTMLOListElement>(null)
  const voices = useLocalVoices()

  useEffect(() => {
    if (!petId) return
    setError(null)
    void guard(async () => setMessages(await api.chatHistory(petId)))
  }, [petId, guard])
  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'end' })
  }, [messages, busy])

  const send = async (): Promise<void> => {
    const t = text.trim()
    if (!t || !pet || busy) return
    setBusy(true)
    setError(null)
    try {
      const reply = await api.sendChat(pet.id, t)
      setMessages((m) => [...m, reply.user, reply.pet])
      setText('')
      setHeard(false)
      if (settings.speakReplies) speak(reply.pet.text, settings.voice, voices)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  if (!usable.length) {
    return (
      <Card className="mt-5">
        <SectionTitle>Chat</SectionTitle>
        <p className="text-sm text-muted">Add a pet first, then come back to chat with it.</p>
      </Card>
    )
  }

  const where = settings.provider === 'ollama' ? 'Ollama on this computer' : CHAT_PROVIDER_LABELS[settings.provider]
  return (
    <Card className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle hint={status.ready ? `Replies come from ${where}, model ${settings.models[settings.provider]}.` : undefined}>Chat</SectionTitle>
        <div className="flex items-center gap-2">
          <label htmlFor="chat-pet" className="text-sm whitespace-nowrap text-muted">
            Chat with
          </label>
          <select id="chat-pet" className={cx(inputClass, 'w-48')} value={petId} onChange={(e) => setPetId(e.target.value)} disabled={busy}>
            {usable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {!status.ready && status.notReadyReason && (
        <p role="status" data-testid="chat-not-ready" className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-sm">
          {status.notReadyReason}
        </p>
      )}
      <ol ref={listRef} aria-label={`Chat with ${pet?.name ?? 'your pet'}`} className="mt-4 flex max-h-96 min-h-32 flex-col gap-2 overflow-y-auto rounded-xl bg-soft p-3">
        {messages.length === 0 && <li className="text-sm text-muted">No messages yet. Say hello!</li>}
        {messages.map((m) => (
          <li
            key={m.id}
            className={cx('max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap', m.role === 'user' ? 'self-end bg-accent text-accent-ink' : 'self-start bg-card')}
          >
            <span className="sr-only">{m.role === 'user' ? 'You: ' : `${pet?.name ?? 'Pet'}: `}</span>
            {m.text}
          </li>
        ))}
        {busy && <li className="self-start rounded-2xl bg-card px-3 py-2 text-sm text-muted">{pet?.name} is thinking…</li>}
      </ol>
      {error && (
        <p role="alert" className="mt-2 text-sm text-warn">
          {error}
        </p>
      )}
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <textarea
          ref={textRef}
          aria-label="Your message"
          className={cx(inputClass, 'min-h-11 flex-1 resize-y')}
          rows={2}
          maxLength={MAX_CHAT_TEXT}
          value={text}
          disabled={!status.ready}
          placeholder={status.ready ? `Say something to ${pet?.name ?? 'your pet'}…` : ''}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
        />
        {busy ? (
          <Button onClick={() => pet && void api.cancelChat(pet.id)}>
            <Square size={16} aria-hidden="true" />
            Stop
          </Button>
        ) : (
          <Button type="submit" variant="primary" disabled={!status.ready || !text.trim()}>
            <Send size={16} aria-hidden="true" />
            Send
          </Button>
        )}
      </form>
      {canSpeak && (
        <div className="mt-2">
          <MicButton
            disabled={!status.ready || busy}
            onText={(t) => {
              setText((prev) => (prev.trim() ? `${prev.trim()} ${t}` : t).slice(0, MAX_CHAT_TEXT))
              setHeard(true)
              textRef.current?.focus()
            }}
          />
          {heard && (
            <p role="status" className="mt-1 text-xs text-muted">
              Here’s what was heard. Check or change it, then press Send. Nothing is sent until you do.
            </p>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {settings.speakReplies && messages.some((m) => m.role === 'pet') && (
          <Button variant="ghost" onClick={() => speak([...messages].reverse().find((m) => m.role === 'pet')?.text ?? '', settings.voice, voices)}>
            <Volume2 size={16} aria-hidden="true" />
            Read the last reply again
          </Button>
        )}
        <Button variant="ghost" disabled={!messages.length || busy} onClick={() => setConfirmClear(true)}>
          <Trash2 size={16} aria-hidden="true" />
          Delete this chat
        </Button>
      </div>
      {confirmClear && pet && (
        <ConfirmDialog
          title="Delete this chat?"
          body={<p>Every message with {pet.name} is deleted from this computer. This can’t be undone.</p>}
          confirmLabel="Delete chat"
          danger
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false)
            void guard(async () => {
              await api.clearChatHistory(pet.id)
              setMessages([])
            })
          }}
        />
      )}
    </Card>
  )
}

// ---- provider, key, consent, model ------------------------------------------------------------

function ProviderCard({
  status,
  settings,
  onStatus,
  patch,
}: {
  status: CompanionStatus
  settings: CompanionSettings
  onStatus: (s: CompanionStatus) => void
  patch: (p: Partial<CompanionSettings>) => Promise<void>
}) {
  const { guard, toast } = useApp()
  const p = settings.provider
  const ps = status.providers.find((x) => x.provider === p)
  const [key, setKey] = useState('')
  const [test, setTest] = useState<ConnectionTest | null>(null)
  const [testing, setTesting] = useState(false)
  const [consentFor, setConsentFor] = useState<CloudProvider | null>(null)
  const [model, setModel] = useState(settings.models[p])
  const [url, setUrl] = useState(settings.ollamaUrl)
  const savedModel = settings.models[p]
  useEffect(() => setModel(savedModel), [savedModel])
  useEffect(() => {
    setTest(null)
    setKey('')
  }, [p])
  useEffect(() => setUrl(settings.ollamaUrl), [settings.ollamaUrl])

  const models = useMemo(() => [...new Set([...SUGGESTED_MODELS[p], ...(test?.models ?? [])])], [p, test])
  const saveModel = (v: string): void => {
    if (v === settings.models[p]) return
    void patch({ models: { ...settings.models, [p]: v.trim() } })
  }

  const runTest = async (): Promise<void> => {
    setTesting(true)
    try {
      const r = await api.testChatProvider(p)
      setTest(r)
      // Pick a model for the user when none is chosen yet.
      if (r.ok && !settings.models[p] && r.models[0]) {
        setModel(r.models[0])
        await patch({ models: { ...settings.models, [p]: r.models[0] } })
      }
    } catch (err) {
      setTest({ ok: false, message: friendlyError(err), models: [] })
    } finally {
      setTesting(false)
    }
  }

  return (
    <Card className="mt-5">
      <SectionTitle hint="Pick where your pet’s replies come from.">Chat service</SectionTitle>
      <Segmented
        label="Chat service"
        value={p}
        options={CHAT_PROVIDERS.map((x) => ({ value: x, label: CHAT_PROVIDER_LABELS[x] }))}
        onChange={(v) => void patch({ provider: v })}
      />
      <p className="mt-2 text-sm text-muted">{PROVIDER_HINTS[p]}</p>

      {p === 'ollama' ? (
        <div className="mt-4">
          <Field label="Ollama address" htmlFor="ollama-url" hint="Only addresses on this computer are allowed.">
            <input
              id="ollama-url"
              className={inputClass}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={() => url !== settings.ollamaUrl && void patch({ ollamaUrl: url.trim() })}
            />
          </Field>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {!status.secureStorage ? (
            <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm">
              This computer can’t protect saved keys, so online services can’t be used here. Ollama still works.
            </p>
          ) : ps?.hasKey ? (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="ok">
                <KeyRound size={14} aria-hidden="true" /> Key saved
              </Badge>
              <span className="text-sm text-muted">Encrypted by the operating system. It’s never shown again.</span>
              <Button variant="ghost" onClick={() => void guard(async () => onStatus(await api.deleteApiKey(p)))}>
                Remove key
              </Button>
            </div>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void guard(async () => {
                  onStatus(await api.setApiKey(p, key))
                  setKey('')
                  toast('info', 'Key saved.')
                })
              }}
            >
              <div className="flex-1">
                <Field label={`${CHAT_PROVIDER_LABELS[p]} API key`} htmlFor="api-key" hint="Create one in your account on the provider’s website. MyPet never shares it with anyone else.">
                  <input id="api-key" type="password" autoComplete="off" spellCheck={false} className={inputClass} value={key} onChange={(e) => setKey(e.target.value)} />
                </Field>
              </div>
              <Button type="submit" variant="primary" disabled={key.trim().length < 8}>
                Save key
              </Button>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {ps?.consented ? (
              <>
                <Badge tone="ok">
                  <ShieldCheck size={14} aria-hidden="true" /> You agreed to send chats to {CHAT_PROVIDER_LABELS[p]}
                </Badge>
                <Button variant="ghost" onClick={() => void guard(async () => onStatus(await api.setChatConsent(p, false)))}>
                  Withdraw
                </Button>
              </>
            ) : (
              <Button onClick={() => setConsentFor(p)}>Review what’s sent and agree</Button>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <div className="min-w-64 flex-1">
          <Field label="Model" htmlFor="chat-model" hint={p === 'ollama' ? 'A model you downloaded in Ollama.' : 'Bigger models write better replies but cost more per message.'}>
            <input
              id="chat-model"
              list="chat-models"
              className={inputClass}
              value={model}
              spellCheck={false}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => saveModel(model)}
            />
            <datalist id="chat-models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
        </div>
        <Button onClick={() => void runTest()} disabled={testing || (p !== 'ollama' && !ps?.hasKey)}>
          {testing ? 'Testing…' : 'Test connection'}
        </Button>
      </div>
      {test && (
        <p role="status" data-testid="chat-test-result" className={cx('mt-2 text-sm', test.ok ? 'text-ok' : 'text-warn')}>
          {test.message}
          {test.ok && test.models.length > 0 && ` ${test.models.length} model${test.models.length === 1 ? '' : 's'} available.`}
        </p>
      )}

      {consentFor && (
        <Modal title={`Send chats to ${CHAT_PROVIDER_LABELS[consentFor]}?`} onClose={() => setConsentFor(null)}>
          <div className="space-y-3 text-sm">
            <p>When you chat with this service, MyPet sends it:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>what you type, and up to {settings.contextMessages} earlier messages of the same chat so your pet can follow along;</li>
              <li>your pet’s name, species, breed, age note and personality;</li>
              {settings.useMemory && <li>the notes in “What your pets know about you”.</li>}
            </ul>
            <p>
              Never sent: your photos and videos, files, other apps, or anything else on this computer. {CHAT_PROVIDER_LABELS[consentFor]} handles chats under its own privacy
              policy and charges your account for each message.
            </p>
            <p>You can withdraw this at any time here, and switch to Ollama to keep chats on this computer.</p>
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <Button onClick={() => setConsentFor(null)}>Not now</Button>
            <Button
              variant="primary"
              onClick={() =>
                void guard(async () => {
                  onStatus(await api.setChatConsent(consentFor, true))
                  setConsentFor(null)
                })
              }
            >
              I agree
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  )
}

// ---- memory notes ------------------------------------------------------------------------------

function MemoryCard({ settings, patch }: { settings: CompanionSettings; patch: (p: Partial<CompanionSettings>) => Promise<void> }) {
  const { guard } = useApp()
  const [notes, setNotes] = useState<MemoryNote[]>([])
  const [text, setText] = useState('')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => void guard(async () => setNotes(await api.memoryList())), [guard])

  return (
    <Card className="mt-5">
      <SectionTitle hint="Short things you want your pets to remember, like “I’m learning Spanish”. Only what you add here is remembered.">
        What your pets know about you
      </SectionTitle>
      <Switch label="Use these notes in chats" checked={settings.useMemory} onChange={(v) => void patch({ useMemory: v })} />
      <ul className="mt-2 space-y-1.5" aria-label="Notes">
        {notes.map((n) => (
          <li key={n.id} className="flex items-center justify-between gap-3 rounded-xl bg-soft px-3 py-2 text-sm">
            <span className="min-w-0 break-words">{n.text}</span>
            <Button
              variant="ghost"
              aria-label={`Delete note: ${n.text}`}
              onClick={() =>
                void guard(async () => {
                  await api.memoryDelete(n.id)
                  setNotes((l) => l.filter((x) => x.id !== n.id))
                })
              }
            >
              <Trash2 size={16} aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const t = text.trim()
          if (!t) return
          void guard(async () => {
            const n = await api.memoryAdd(t)
            setNotes((l) => [...l, n])
            setText('')
          })
        }}
      >
        <input
          aria-label="New note"
          className={cx(inputClass, 'flex-1')}
          maxLength={MAX_MEMORY_TEXT}
          value={text}
          placeholder="Something to remember"
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" disabled={!text.trim() || notes.length >= MAX_MEMORY_NOTES}>
          Add note
        </Button>
        <Button variant="ghost" disabled={!notes.length} onClick={() => setConfirm(true)}>
          Delete all notes
        </Button>
      </form>
      {confirm && (
        <ConfirmDialog
          title="Delete all notes?"
          body={<p>Your pets forget everything in this list.</p>}
          confirmLabel="Delete all"
          danger
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false)
            void guard(async () => {
              await api.memoryClear()
              setNotes([])
            })
          }}
        />
      )}
    </Card>
  )
}

// ---- history and voice --------------------------------------------------------------------------

function PrivacyCard({ settings, patch }: { settings: CompanionSettings; patch: (p: Partial<CompanionSettings>) => Promise<void> }) {
  const { guard, toast } = useApp()
  const voices = useLocalVoices()
  const [confirmOff, setConfirmOff] = useState(false)
  const [confirmAll, setConfirmAll] = useState(false)
  return (
    <Card className="mt-5">
      <SectionTitle>History and voice</SectionTitle>
      <Switch
        label="Keep chats on this computer"
        description="Off: chats are forgotten when MyPet closes, and saved chats are deleted."
        checked={settings.saveHistory}
        onChange={(v) => (v ? void patch({ saveHistory: true }) : setConfirmOff(true))}
      />
      <div className="py-3">
        <Slider
          label="Earlier messages sent with each new one"
          value={settings.contextMessages}
          min={0}
          max={MAX_CONTEXT_MESSAGES}
          step={2}
          format={(v) => (v === 0 ? 'None' : `${v}`)}
          onCommit={(v) => void patch({ contextMessages: v })}
        />
      </div>
      <Switch
        label="Read replies aloud"
        description={voices.length ? 'Uses a voice installed on this computer.' : 'No voices are installed on this computer.'}
        checked={settings.speakReplies}
        disabled={!voices.length && !settings.speakReplies}
        onChange={(v) => void patch({ speakReplies: v })}
      />
      {settings.speakReplies && voices.length > 0 && (
        <Field label="Voice" htmlFor="chat-voice">
          <select id="chat-voice" className={inputClass} value={settings.voice} onChange={(e) => void patch({ voice: e.target.value })}>
            <option value="">System default</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <p className="mt-3 text-sm text-muted">Talking to your pet by voice isn’t available yet: speech recognition in this app would need an online service.</p>
      <div className="mt-3">
        <Button variant="ghost" onClick={() => setConfirmAll(true)}>
          <Trash2 size={16} aria-hidden="true" />
          Delete every chat
        </Button>
      </div>
      {confirmOff && (
        <ConfirmDialog
          title="Stop keeping chats?"
          body={<p>Saved chats with all your pets are deleted from this computer now, and new ones are forgotten when MyPet closes.</p>}
          confirmLabel="Stop and delete"
          danger
          onCancel={() => setConfirmOff(false)}
          onConfirm={() => {
            setConfirmOff(false)
            void patch({ saveHistory: false })
          }}
        />
      )}
      {confirmAll && (
        <ConfirmDialog
          title="Delete every chat?"
          body={<p>Chats with all your pets are deleted from this computer. This can’t be undone.</p>}
          confirmLabel="Delete all chats"
          danger
          onCancel={() => setConfirmAll(false)}
          onConfirm={() => {
            setConfirmAll(false)
            void guard(async () => {
              await api.clearChatHistory(null)
              toast('info', 'All chats deleted.')
            })
          }}
        />
      )}
    </Card>
  )
}
