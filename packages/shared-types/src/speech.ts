import { z } from 'zod'

/**
 * Optional offline voice input: push-to-talk, transcribed on this computer by whisper.cpp with a
 * model the user chooses to download. Nothing is recorded unless the user presses the microphone
 * button, recordings are deleted right after they're transcribed, and the text is only put in the
 * message box for the user to check and send (or not).
 */
export const SPEECH_MODELS = ['tiny', 'base'] as const
export type SpeechModel = (typeof SPEECH_MODELS)[number]

export interface SpeechModelInfo {
  label: string
  file: string
  /** Approximate download size in MiB, shown before downloading. */
  sizeMiB: number
  /** SHA-1 published by whisper.cpp (models/README.md); the download is checked against it. */
  sha1: string
  url: string
  note: string
}

const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/'

export const SPEECH_MODEL_INFO: Record<SpeechModel, SpeechModelInfo> = {
  tiny: { label: 'Small and fast', file: 'ggml-tiny.bin', sizeMiB: 75, sha1: 'bd577a113a864445d4c299885e0cb97d4ba92b5f', url: `${HF}ggml-tiny.bin`, note: 'Good for short, clear sentences.' },
  base: { label: 'More accurate', file: 'ggml-base.bin', sizeMiB: 142, sha1: '465707469ff3a37a2b9b8d8f89f2f99de7299dac', url: `${HF}ggml-base.bin`, note: 'Better with accents and noise; a little slower.' },
}

/** Where the models come from, and their licence, shown before any download. */
export const SPEECH_MODEL_SOURCE = 'huggingface.co/ggerganov/whisper.cpp'
export const SPEECH_MODEL_LICENSE = 'OpenAI Whisper model weights (MIT licence), converted for whisper.cpp (MIT licence)'

export const SPEECH_LANGUAGES = ['auto', 'en', 'de', 'es', 'fr', 'it', 'ja', 'nl', 'pl', 'pt', 'zh'] as const
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number]
export const SPEECH_LANGUAGE_LABELS: Record<SpeechLanguage, string> = {
  auto: 'Detect automatically',
  en: 'English',
  de: 'German',
  es: 'Spanish',
  fr: 'French',
  it: 'Italian',
  ja: 'Japanese',
  nl: 'Dutch',
  pl: 'Polish',
  pt: 'Portuguese',
  zh: 'Chinese',
}

/** Longest recording, in seconds; it stops by itself after this. */
export const SPEECH_MAX_SECONDS = 30
export const SPEECH_SAMPLE_RATE = 16000

export const SpeechSettingsSchema = z.object({
  /** Show the microphone button. Off by default. */
  enabled: z.boolean(),
  model: z.enum(SPEECH_MODELS),
  language: z.enum(SPEECH_LANGUAGES),
})
export type SpeechSettings = z.infer<typeof SpeechSettingsSchema>

export const DEFAULT_SPEECH_SETTINGS: SpeechSettings = { enabled: false, model: 'tiny', language: 'auto' }

export interface SpeechDownload {
  model: SpeechModel
  receivedBytes: number
  totalBytes: number | null
  state: 'downloading' | 'checking'
}

export interface SpeechStatus {
  installed: Record<SpeechModel, boolean>
  download: SpeechDownload | null
  /** The last download's problem, in plain words. */
  error: string | null
  /** The recogniser is part of this copy of MyPet (false only in a damaged install). */
  engine: boolean | null
}

export interface SpeechResult {
  text: string
  seconds: number
}
