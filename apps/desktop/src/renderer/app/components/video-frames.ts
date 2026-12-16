import { MAX_ANIMATION_FRAMES, MAX_CLIP_SECONDS, MAX_FRAME_DATA_BYTES } from '@mypet/shared-types'

export interface DecodedFrames {
  frames: Uint8Array<ArrayBuffer>[]
  hasAlpha: boolean
  width: number
  height: number
  duration: number
}

const MAX_SIDE = 768

function once(target: HTMLMediaElement, event: string, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('The video took too long to respond.'))
    }, timeoutMs)
    const ok = (): void => {
      cleanup()
      resolve()
    }
    const fail = (): void => {
      cleanup()
      reject(new Error("This video couldn't be opened here. Transparent videos must be WebM (VP8 or VP9 with alpha)."))
    }
    const cleanup = (): void => {
      clearTimeout(timer)
      target.removeEventListener(event, ok)
      target.removeEventListener('error', fail)
    }
    target.addEventListener(event, ok, { once: true })
    target.addEventListener('error', fail, { once: true })
  })
}

async function seek(video: HTMLVideoElement, t: number): Promise<void> {
  const done = once(video, 'seeked')
  video.currentTime = t
  await done
}

/** True if some pixel is not fully opaque. */
export function hasTransparency(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 255) < 250) return true
  return false
}

/**
 * Decode a transparent WebM into PNG frames using the app's built-in video decoder, which keeps the
 * alpha channel (the processing worker's decoder does not). Nothing leaves this computer.
 */
export async function decodeVideoFrames(
  file: File,
  fps: number,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<DecodedFrames> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.playsInline = true
  try {
    const loaded = once(video, 'loadeddata')
    video.src = url
    await loaded
    let duration = video.duration
    if (!Number.isFinite(duration)) {
      // Some recorders leave the length out; seeking far ahead makes the decoder find it.
      await seek(video, 1e7)
      duration = video.duration
    }
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("This video's length couldn't be read.")
    const k = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight))
    const width = Math.max(1, Math.round(video.videoWidth * k))
    const height = Math.max(1, Math.round(video.videoHeight * k))
    const total = Math.min(MAX_ANIMATION_FRAMES, Math.max(2, Math.floor(Math.min(duration, MAX_CLIP_SECONDS) * fps)))
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Drawing is not available.')
    const frames: Uint8Array<ArrayBuffer>[] = []
    let bytes = 0
    let hasAlpha = false
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      await seek(video, Math.min(duration - 0.001, i / fps))
      ctx.clearRect(0, 0, width, height)
      ctx.drawImage(video, 0, 0, width, height)
      if (i < 3 && !hasAlpha) hasAlpha = hasTransparency(ctx.getImageData(0, 0, width, height).data)
      if (i === 2 && !hasAlpha) break
      const blob = await canvas.convertToBlob({ type: 'image/png' })
      const png = new Uint8Array(await blob.arrayBuffer())
      bytes += png.byteLength
      if (bytes > MAX_FRAME_DATA_BYTES) throw new Error('This video makes too many large frames. Choose fewer frames per second or a shorter video.')
      frames.push(png)
      onProgress?.(i + 1, total)
    }
    return { frames, hasAlpha, width, height, duration }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
