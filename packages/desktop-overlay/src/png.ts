import type { Size } from '@mypet/shared-types'

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** Largest image side accepted for a pet frame. Protects against decompression bombs. */
export const MAX_IMAGE_SIDE = 8192

/** Read width and height from a PNG header without decoding the image. Returns null if not a valid PNG. */
export function readPngSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 24) return null
  for (let i = 0; i < PNG_SIGNATURE.length; i++) if (bytes[i] !== PNG_SIGNATURE[i]) return null
  // First chunk must be IHDR: length(4) + "IHDR"(4) + width(4) + height(4).
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width === 0 || height === 0 || width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) return null
  return { width, height }
}
