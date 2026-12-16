import { VideoAnimationRequestSchema, type VideoAnimationRequest } from '@mypet/shared-types'

/** Worked out for each imported video and kept with it (pet_media.meta_json). */
export interface VideoMeta {
  fps: number
  frameCount: number
  thumbs: { time: number; file: string }[]
  thumbsStatus: 'pending' | 'ready' | 'failed'
}

/** How an imported animation was made (pet_animations.params_json for imports). */
export interface ImportParams {
  kind: 'animated' | 'spritesheet' | 'frames' | 'frame-data'
  fps: number | null
  columns?: number
  rows?: number
  frameCount?: number
  removeBackground: boolean
  /** Shown as where the animation came from. */
  originName: string
}

export function parseVideoMeta(json: string | null): VideoMeta | null {
  if (!json) return null
  try {
    const v = JSON.parse(json) as Partial<VideoMeta>
    if (typeof v.fps !== 'number' || !Array.isArray(v.thumbs)) return null
    return {
      fps: v.fps,
      frameCount: typeof v.frameCount === 'number' ? v.frameCount : 0,
      thumbs: v.thumbs.filter((t) => typeof t?.time === 'number' && typeof t?.file === 'string' && /^thumb_\d{2}\.jpg$/.test(t.file)),
      thumbsStatus: v.thumbsStatus === 'ready' || v.thumbsStatus === 'failed' ? v.thumbsStatus : 'pending',
    }
  } catch {
    return null
  }
}

export function parseImportParams(json: string | null): ImportParams | null {
  if (!json) return null
  try {
    const v = JSON.parse(json) as Partial<ImportParams>
    if (!v || !['animated', 'spritesheet', 'frames', 'frame-data'].includes(String(v.kind))) return null
    return v as ImportParams
  } catch {
    return null
  }
}

export function parseVideoRequest(json: string | null): VideoAnimationRequest | null {
  if (!json) return null
  try {
    const r = VideoAnimationRequestSchema.safeParse(JSON.parse(json))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

/** Number of frames a part of a video becomes. */
export function frameCountFor(start: number, end: number, fps: number): number {
  return Math.max(0, Math.round((end - start) * fps))
}

/** Check a trim range against an animation's frames (trimEnd 0 means "to the end"). */
export function checkTrim(frameCount: number, trimStart: number, trimEnd: number): string | null {
  if (trimStart < 0 || trimEnd < 0) return 'Invalid trim.'
  if (trimStart >= frameCount) return 'The trim starts after the last frame.'
  if (trimEnd > frameCount) return 'The trim ends after the last frame.'
  if (trimEnd !== 0 && trimEnd - trimStart < 1) return 'Keep at least one frame.'
  return null
}
