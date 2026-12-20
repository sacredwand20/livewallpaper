import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Mic, Square, Trash2, X } from 'lucide-react'
import {
  SPEECH_LANGUAGES,
  SPEECH_LANGUAGE_LABELS,
  SPEECH_MAX_SECONDS,
  SPEECH_MODELS,
  SPEECH_MODEL_INFO,
  SPEECH_MODEL_LICENSE,
  SPEECH_MODEL_SOURCE,
  SPEECH_SAMPLE_RATE,
  type SpeechLanguage,
  type SpeechModel,
  type SpeechStatus,
} from '@mypet/shared-types'
import { friendlyError, useApp } from '../state'
import { Badge, Button, Card, ConfirmDialog, Field, ProgressBar, SectionTitle, Switch, cx, inputClass } from '../ui'

const api = window.mypet

export function useSpeechStatus(): SpeechStatus | null {
  const [status, setStatus] = useState<SpeechStatus | null>(null)
  useEffect(() => {
    void api.speechStatus().then(setStatus, () => undefined)
    return api.onSpeechChanged(setStatus)
  }, [])
  return status
}

type Phase = 'idle' | 'starting' | 'recording' | 'transcribing'

/**
 * Push-to-talk. The microphone is opened only when the button is pressed, shown as recording the
 * whole time, and closed on Stop, Cancel, after SPEECH_MAX_SECONDS, or when the page goes away.
 * Samples stay in memory until they're handed to the app to transcribe; nothing is saved.
 */
function useRecorder(onText: (text: string) => void) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const rec = useRef<{ stream: MediaStream; ctx: AudioContext; node: ScriptProcessorNode; chunks: Float32Array[]; started: number; timer: number } | null>(null)

  const release = useCallback((): Float32Array[] => {
    const r = rec.current
    rec.current = null
    if (!r) return []
    window.clearInterval(r.timer)
    r.node.onaudioprocess = null
    r.node.disconnect()
    for (const t of r.stream.getTracks()) t.stop()
    void r.ctx.close().catch(() => undefined)
    setLevel(0)
    return r.chunks
  }, [])

  const stop = useCallback(async (): Promise<void> => {
    if (!rec.current) return
    const chunks = release()
    const length = chunks.reduce((n, c) => n + c.length, 0)
    const all = new Float32Array(length)
    let at = 0
    for (const c of chunks) {
      all.set(c, at)
      at += c.length
    }
    setPhase('transcribing')
    try {
      const r = await api.speechTranscribe(all)
      if (r.text) onText(r.text)
      else setError("No words were heard. Try again a little closer to the microphone.")
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setPhase('idle')
    }
  }, [onText, release])
  const stopRef = useRef(stop)
  stopRef.current = stop

  const cancel = useCallback((): void => {
    release()
    setPhase('idle')
  }, [release])

  const start = useCallback(async (): Promise<void> => {
    if (rec.current || phase !== 'idle') return
    setError(null)
    setPhase('starting')
    try {
      if (!(await api.speechArm())) throw new Error('Voice input isn’t ready. Turn it on and download a speech model below.')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false })
      const ctx = new AudioContext({ sampleRate: SPEECH_SAMPLE_RATE })
      const source = ctx.createMediaStreamSource(stream)
      const node = ctx.createScriptProcessor(4096, 1, 1)
      const chunks: Float32Array[] = []
      node.onaudioprocess = (e) => {
        const data = new Float32Array(e.inputBuffer.getChannelData(0))
        chunks.push(data)
        let sum = 0
        for (let i = 0; i < data.length; i += 8) sum += data[i]! * data[i]!
        setLevel(Math.min(1, Math.sqrt(sum / (data.length / 8)) * 6))
      }
      source.connect(node)
      // A ScriptProcessor only runs while connected to the output; it writes silence there.
      node.connect(ctx.destination)
      const started = Date.now()
      const timer = window.setInterval(() => {
        const s = (Date.now() - started) / 1000
        setSeconds(s)
        if (s >= SPEECH_MAX_SECONDS) void stopRef.current()
      }, 200)
      rec.current = { stream, ctx, node, chunks, started, timer }
      setSeconds(0)
      setPhase('recording')
    } catch (err) {
      release()
      setPhase('idle')
      const name = (err as { name?: string }).name
      setError(
        name === 'NotAllowedError'
          ? 'MyPet wasn’t allowed to use the microphone. Check that voice input is on, and that Windows lets apps use the microphone (Settings → Privacy & security → Microphone).'
          : name === 'NotFoundError'
            ? 'No microphone was found.'
            : friendlyError(err),
      )
    }
  }, [phase, release])

  // Never keep the microphone open after leaving the page.
  useEffect(() => () => void release(), [release])

  return { phase, seconds, level, error, start, stop, cancel, clearError: () => setError(null) }
}

/** The microphone button next to a message box, with the recording indicator, Stop and Cancel. */
export function MicButton({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
  const r = useRecorder(onText)
  if (r.phase === 'recording') {
    return (
      <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite" data-testid="recording">
        <span className="inline-flex items-center gap-2 rounded-xl bg-warn-soft px-3 py-2 text-sm font-medium">
          <span className="relative inline-flex h-3 w-3" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-red-600" />
          </span>
          Recording {Math.floor(r.seconds)} s / {SPEECH_MAX_SECONDS} s
          <span className="h-2 w-12 overflow-hidden rounded-full bg-card" aria-hidden="true">
            <span className="block h-full bg-red-600 transition-[width]" style={{ width: `${Math.round(r.level * 100)}%` }} />
          </span>
        </span>
        <Button variant="primary" onClick={() => void r.stop()}>
          <Square size={16} aria-hidden="true" />
          Stop
        </Button>
        <Button variant="ghost" onClick={r.cancel}>
          <X size={16} aria-hidden="true" />
          Cancel
        </Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <Button onClick={() => void r.start()} disabled={disabled || r.phase !== 'idle'} aria-label="Speak a message" title="Speak a message (the microphone is used only until you press Stop)">
        <Mic size={16} aria-hidden="true" />
        {r.phase === 'transcribing' ? 'Turning speech into text…' : r.phase === 'starting' ? 'Opening the microphone…' : 'Speak'}
      </Button>
      {r.error && (
        <p role="alert" className="max-w-md text-xs text-warn">
          {r.error}
        </p>
      )}
    </div>
  )
}

const mib = (bytes: number): string => `${Math.round(bytes / (1024 * 1024))} MB`

/** Voice input settings: off by default; the model is downloaded only when the user asks. */
export function VoiceInputCard() {
  const { settings, updateSettings, guard } = useApp()
  const status = useSpeechStatus()
  const [confirm, setConfirm] = useState<SpeechModel | null>(null)
  const [remove, setRemove] = useState<SpeechModel | null>(null)
  if (!settings || !status) return null
  const s = settings.speech
  const dl = status.download

  return (
    <Card className="mt-5">
      <SectionTitle hint="Say your message instead of typing it. Speech is turned into text on this computer; nothing you say is uploaded.">Voice input</SectionTitle>
      <Switch
        label="Show a Speak button in the chat"
        description="The microphone is used only while you’re recording, after you press Speak, and you see the text before anything is sent."
        checked={s.enabled}
        onChange={(v) => void updateSettings({ speech: { enabled: v } })}
      />
      {s.enabled && (
        <>
          <ul className="mt-4 flex flex-col gap-2" aria-label="Speech models">
            {SPEECH_MODELS.map((m) => {
              const info = SPEECH_MODEL_INFO[m]
              const here = status.installed[m]
              const loading = dl?.model === m
              return (
                <li key={m} className={cx('rounded-xl border px-3 py-2.5', s.model === m ? 'border-accent' : 'border-line')}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="radio" name="speech-model" checked={s.model === m} onChange={() => void updateSettings({ speech: { model: m } })} />
                      {info.label} ({info.sizeMiB} MB)
                      {here && <Badge tone="ok">Downloaded</Badge>}
                    </label>
                    {here ? (
                      <Button variant="ghost" onClick={() => setRemove(m)}>
                        <Trash2 size={16} aria-hidden="true" />
                        Remove
                      </Button>
                    ) : loading ? (
                      <Button variant="ghost" onClick={() => void guard(() => api.speechCancelDownload())}>
                        <X size={16} aria-hidden="true" />
                        Cancel download
                      </Button>
                    ) : (
                      <Button onClick={() => setConfirm(m)} disabled={!!dl}>
                        <Download size={16} aria-hidden="true" />
                        Download
                      </Button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">{info.note}</p>
                  {loading && dl && (
                    <div className="mt-2">
                      <ProgressBar value={dl.totalBytes ? dl.receivedBytes / dl.totalBytes : 0} label={`Downloading the ${info.label.toLowerCase()} speech model`} />
                      <p className="mt-1 text-xs text-muted">
                        {dl.state === 'checking' ? 'Checking the download…' : `${mib(dl.receivedBytes)}${dl.totalBytes ? ` of ${mib(dl.totalBytes)}` : ''}`}
                      </p>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {status.error && (
            <p role="alert" className="mt-2 text-sm text-warn">
              {status.error}
            </p>
          )}
          {status.engine === false && (
            <p role="alert" className="mt-2 text-sm text-warn">
              The speech recogniser is missing from this copy of MyPet. Reinstall MyPet to repair it.
            </p>
          )}
          <div className="mt-4 max-w-xs">
            <Field label="Language you speak" htmlFor="speech-language">
              <select
                id="speech-language"
                className={inputClass}
                value={s.language}
                onChange={(e) => void updateSettings({ speech: { language: e.target.value as SpeechLanguage } })}
              >
                {SPEECH_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {SPEECH_LANGUAGE_LABELS[l]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="mt-3 text-xs text-muted">
            Models: {SPEECH_MODEL_LICENSE}. Downloaded from {SPEECH_MODEL_SOURCE} and checked against the published checksum. Recordings are kept in
            memory, turned into text by MyPet’s own engine (whisper.cpp) and deleted at once.
          </p>
        </>
      )}
      {confirm && (
        <ConfirmDialog
          title={`Download the ${SPEECH_MODEL_INFO[confirm].label.toLowerCase()} speech model?`}
          body={
            <>
              <p>
                About {SPEECH_MODEL_INFO[confirm].sizeMiB} MB is downloaded once from {SPEECH_MODEL_SOURCE} and kept in MyPet’s data folder. Nothing of yours is sent.
              </p>
              <p className="mt-2 text-sm text-muted">{SPEECH_MODEL_LICENSE}.</p>
            </>
          }
          confirmLabel="Download"
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            const m = confirm
            setConfirm(null)
            void updateSettings({ speech: { model: m } })
            void api.speechDownload(m).catch(() => undefined)
          }}
        />
      )}
      {remove && (
        <ConfirmDialog
          title="Remove this speech model?"
          body={<p>It can be downloaded again at any time.</p>}
          confirmLabel="Remove"
          danger
          onCancel={() => setRemove(null)}
          onConfirm={() => {
            const m = remove
            setRemove(null)
            void guard(() => api.speechRemove(m))
          }}
        />
      )}
    </Card>
  )
}
