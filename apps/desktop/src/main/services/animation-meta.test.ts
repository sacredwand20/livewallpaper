import { describe, expect, it } from 'vitest'
import { checkTrim, frameCountFor, parseImportParams, parseVideoMeta, parseVideoRequest } from './animation-meta'

const request = {
  mediaId: '6f1c2f0e-8d1e-4a43-9a51-2f5b8f0f6b11',
  name: 'Walk',
  start: 1,
  end: 3.5,
  fps: 12,
  subject: null,
  stabilize: true,
  lockGround: true,
  autoLoop: false,
}

describe('animation settings', () => {
  it('counts the frames a part of a video becomes', () => {
    expect(frameCountFor(1, 3.5, 12)).toBe(30)
    expect(frameCountFor(0, 20, 30)).toBe(600)
    expect(frameCountFor(2, 1, 12)).toBe(0)
  })

  it('checks trims against the frames an animation has', () => {
    expect(checkTrim(30, 0, 0)).toBeNull()
    expect(checkTrim(30, 5, 20)).toBeNull()
    expect(checkTrim(30, 29, 0)).toBeNull()
    expect(checkTrim(30, 30, 0)).toMatch(/after the last frame/)
    expect(checkTrim(30, 0, 31)).toMatch(/after the last frame/)
    expect(checkTrim(30, 10, 10)).toMatch(/at least one frame/)
    expect(checkTrim(30, 10, 5)).toMatch(/at least one frame/)
  })

  it('reads stored video requests and rejects damaged ones', () => {
    expect(parseVideoRequest(JSON.stringify(request))).toEqual(request)
    expect(parseVideoRequest(JSON.stringify({ ...request, end: 40 }))).toBeNull()
    expect(parseVideoRequest('{not json')).toBeNull()
    expect(parseVideoRequest(null)).toBeNull()
  })

  it('reads video details and only keeps preview files the app named', () => {
    const meta = parseVideoMeta(
      JSON.stringify({
        fps: 29.97,
        frameCount: 300,
        thumbs: [
          { time: 0.5, file: 'thumb_00.jpg' },
          { time: 1, file: '../../secret.jpg' },
        ],
        thumbsStatus: 'ready',
      }),
    )
    expect(meta).toEqual({ fps: 29.97, frameCount: 300, thumbs: [{ time: 0.5, file: 'thumb_00.jpg' }], thumbsStatus: 'ready' })
    expect(parseVideoMeta(JSON.stringify({ fps: 30, thumbs: [] }))?.thumbsStatus).toBe('pending')
    expect(parseVideoMeta('[]')).toBeNull()
  })

  it('reads import settings', () => {
    expect(parseImportParams(JSON.stringify({ kind: 'spritesheet', fps: 12, columns: 4, rows: 2, removeBackground: false, originName: 'a.png' }))?.kind).toBe(
      'spritesheet',
    )
    expect(parseImportParams(JSON.stringify({ kind: 'other' }))).toBeNull()
  })
})
