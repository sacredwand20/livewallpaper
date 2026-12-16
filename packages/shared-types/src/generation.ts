import { z } from 'zod'
import { isLoopbackHttpUrl } from './companion'

// ---- optional AI animation generation (ComfyUI on this computer) ------------------------------
//
// MyPet doesn't bundle, download or run an AI model for this. The user installs ComfyUI and the
// models they choose, exports a workflow in ComfyUI's "API format", and MyPet:
//   1. sends the pet's own cut-out photo to that ComfyUI on this computer,
//   2. runs the workflow with that photo in place of {{PET_IMAGE}},
//   3. imports the frames it makes as an animation marked "AI-generated" that waits for approval.
// Workflows must use {{PET_IMAGE}}: a generation always starts from the pet's own photo.

export const DEFAULT_COMFY_URL = 'http://127.0.0.1:8188'

export const PLACEHOLDERS = {
  image: '{{PET_IMAGE}}',
  prompt: '{{PROMPT}}',
  seed: '{{SEED}}',
} as const

export const MAX_WORKFLOW_BYTES = 1024 * 1024
/** A run may return at most this many files. */
export const MAX_GENERATED_FILES = 300
/** Give up on a run after this long. */
export const GENERATION_TIMEOUT_MS = 60 * 60 * 1000

export const GenerationSettingsSchema = z.object({
  /** Where ComfyUI listens. Only addresses on this computer are allowed. */
  comfyUrl: z
    .string()
    .max(200)
    .refine((v) => isLoopbackHttpUrl(v), 'Use an address on this computer, like http://127.0.0.1:8188'),
})
export type GenerationSettings = z.infer<typeof GenerationSettingsSchema>

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = { comfyUrl: DEFAULT_COMFY_URL }

/** One node of a ComfyUI workflow in API format. */
export const ComfyNodeSchema = z
  .object({
    class_type: z.string().min(1).max(200),
    inputs: z.record(z.string(), z.unknown()),
  })
  .loose()
export const ComfyWorkflowSchema = z.record(z.string().max(40), ComfyNodeSchema).refine((w) => Object.keys(w).length > 0 && Object.keys(w).length <= 500, 'A workflow needs 1 to 500 nodes.')
export type ComfyWorkflow = z.infer<typeof ComfyWorkflowSchema>

export interface WorkflowInfo {
  /** The file name it was imported from. */
  name: string
  nodeCount: number
  usesPrompt: boolean
  usesSeed: boolean
  importedAt: string
}

export interface ComfyDevice {
  name: string
  /** cuda, mps, cpu… as ComfyUI reports it. */
  type: string
  vramGB: number | null
}

export interface ComfyCheck {
  reachable: boolean
  message: string
  /** What ComfyUI says it runs on. */
  devices: ComfyDevice[]
  /** ComfyUI only has a CPU (very slow for video models). */
  cpuOnly: boolean
  comfyVersion: string | null
}

export interface LocalHardware {
  cpu: string
  cores: number
  ramGB: number
  /** Graphics adapters Chromium reports (names may be generic). */
  gpus: string[]
}

export const GenerationRequestSchema = z
  .object({
    petId: z.uuid(),
    poseId: z.uuid(),
    name: z.string().trim().min(1).max(60),
    prompt: z.string().trim().max(500),
    fps: z.number().int().min(1).max(30),
    removeBackground: z.boolean(),
  })
  .strict()
export type GenerationRequest = z.infer<typeof GenerationRequestSchema>

export type GenerationState = 'idle' | 'uploading' | 'queued' | 'running' | 'downloading' | 'importing' | 'done' | 'failed' | 'cancelled'

export interface GenerationStatus {
  state: GenerationState
  petId: string | null
  message: string
  /** The animation made from the result (waits for approval). */
  animationId: string | null
  startedAt: string | null
}
