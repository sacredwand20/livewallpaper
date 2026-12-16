import { randomUUID } from 'node:crypto'
import { copyFile, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import type { AnimationRecord, MediaRecord } from '@mypet/database'
import {
  MAX_ANIMATION_FRAMES,
  type AddMediaResult,
  type AnimationImportRequest,
  type AnimationPatch,
  type FrameDataImport,
  type VideoAnimationRequest,
} from '@mypet/shared-types'
import type { Logger } from '../logger'
import { checkTrim, frameCountFor, parseImportParams, parseVideoMeta, parseVideoRequest, type ImportParams, type VideoMeta } from './animation-meta'
import { ImportError, LIMITS, sniffFile } from './pet-files'
import type { PetService } from './pet-service'
import { friendly, type ProcessingService } from './processing-service'

interface Manifest {
  frameCount: number
  fps: number
  width: number
  height: number
  anchorX: number
  groundY: number
}

const THUMB_COUNT = 12
const OUTPUT_SIDE = 512
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * Animations made from the pet's own videos and from imported animation files. Results always
 * start unapproved: the user reviews an animation in the studio before it is used on the desktop.
 */
export class AnimationService {
  constructor(
    private readonly pets: PetService,
    private readonly processing: ProcessingService,
    private readonly log: Logger,
    private readonly notify: { pet: (petId: string) => void },
  ) {}

  // ---- videos --------------------------------------------------------------------------------

  /** Copy videos into the pet's folder and read their details. Preview images follow in the background. */
  async addVideos(petId: string, paths: string[]): Promise<AddMediaResult> {
    this.pets.require(petId)
    const problems: string[] = []
    let added = 0
    for (const source of paths.slice(0, 10)) {
      try {
        await this.addVideo(petId, source)
        added++
      } catch (err) {
        problems.push(friendly(err))
      }
    }
    if (paths.length > 10) problems.push('Only the first 10 videos were added. Add the rest in another go.')
    if (added) this.notify.pet(petId)
    return { added, problems }
  }

  private async addVideo(petId: string, source: string): Promise<void> {
    const files = this.pets.files
    const imported = await files.importOriginal(petId, source, ['video'])
    if (this.pets.media.findBySha(petId, imported.sha256)) {
      await files.removeStored(petId, imported.storedFile)
      throw new ImportError('duplicate', `"${imported.originalName}" is already one of this pet's videos.`)
    }
    const media = this.pets.media.insert({
      id: imported.mediaId,
      petId,
      kind: 'video',
      originalName: imported.originalName,
      storedFile: imported.storedFile,
      sha256: imported.sha256,
      bytes: imported.bytes,
      width: null,
      height: null,
      durationMs: null,
    })
    const job = this.processing.startJob(petId, 'video', media.id, `Reading "${imported.originalName}"`)
    try {
      const info = await this.processing.runJob<{ width: number; height: number; fps: number; frameCount: number; durationSec: number }>(
        job,
        'probe_video',
        { input: files.storedPath(petId, media.storedFile) },
      )
      const meta: VideoMeta = { fps: info.fps, frameCount: info.frameCount, thumbs: [], thumbsStatus: 'pending' }
      this.pets.media.update(media.id, {
        width: info.width,
        height: info.height,
        durationMs: Math.round(info.durationSec * 1000),
        metaJson: JSON.stringify(meta),
      })
    } catch (err) {
      this.pets.media.delete(media.id)
      await files.removeStored(petId, media.storedFile)
      throw new ImportError('video', `"${imported.originalName}": ${friendly(err)}`)
    }
    void this.makeThumbnails(media.id).catch(() => {})
  }

  /** Preview images along a video, used for trimming (they work for every format the worker reads). */
  async makeThumbnails(mediaId: string): Promise<void> {
    const media = this.pets.media.get(mediaId)
    if (!media || media.kind !== 'video') return
    const meta = parseVideoMeta(media.metaJson) ?? { fps: 30, frameCount: 0, thumbs: [], thumbsStatus: 'pending' as const }
    const dir = this.pets.files.mediaDir(media.petId, media.id)
    const job = this.processing.startJob(media.petId, 'video', media.id, `Making previews of "${media.originalName}"`)
    try {
      await this.pets.files.ensureDir(dir)
      const r = await this.processing.runJob<{ thumbnails: { time: number; file: string }[] }>(job, 'video_thumbnails', {
        input: this.pets.files.storedPath(media.petId, media.storedFile),
        outDir: dir,
        count: THUMB_COUNT,
        maxSide: 240,
      })
      if (!this.pets.media.get(mediaId)) return
      this.pets.media.update(mediaId, { metaJson: JSON.stringify({ ...meta, thumbs: r.thumbnails, thumbsStatus: 'ready' }) })
    } catch (err) {
      if (this.pets.media.get(mediaId)) this.pets.media.update(mediaId, { metaJson: JSON.stringify({ ...meta, thumbsStatus: 'failed' }) })
      this.log.warn('Video previews failed', { reason: friendly(err) })
    } finally {
      this.notify.pet(media.petId)
    }
  }

  /** Previews interrupted when the app last closed are made again. */
  async resumeThumbnails(): Promise<void> {
    for (const p of this.pets.pets.list()) {
      for (const m of this.pets.media.listForPet(p.id)) {
        if (m.kind === 'video' && parseVideoMeta(m.metaJson)?.thumbsStatus === 'pending') await this.makeThumbnails(m.id)
      }
    }
  }

  /** Delete the app's copy of a video or sound. Animations made from a video are kept. */
  async deleteMedia(mediaId: string): Promise<void> {
    const media = this.pets.media.get(mediaId)
    if (!media) return
    if (media.kind === 'photo') throw new Error('Delete a photo from its card in the Photos section.')
    await this.processing.cancelForTarget(media.id)
    for (const a of this.pets.animations.listForPet(media.petId)) {
      if (a.mediaId === media.id && a.status === 'pending') await this.processing.cancelForTarget(a.id)
    }
    this.pets.media.delete(media.id)
    if (media.kind === 'sound') this.pets.forgetSound(media.petId, media.id)
    await this.pets.files.removeStored(media.petId, media.storedFile)
    await this.pets.files.removeDir(this.pets.files.mediaDir(media.petId, media.id))
    this.notify.pet(media.petId)
  }

  /** Start making an animation from part of one of the pet's videos. */
  async createFromVideo(petId: string, req: VideoAnimationRequest): Promise<string> {
    this.pets.require(petId)
    const media = this.pets.media.get(req.mediaId)
    if (!media || media.petId !== petId || media.kind !== 'video') throw new Error('That video is no longer available. Add it again.')
    const duration = (media.durationMs ?? 0) / 1000
    if (duration > 0 && req.end > duration + 0.05) throw new Error('The selected part goes past the end of the video.')
    const frames = frameCountFor(req.start, req.end, req.fps)
    if (frames < 2) throw new Error('The selected part is too short. Choose a longer part or more frames per second.')
    if (frames > MAX_ANIMATION_FRAMES) {
      throw new Error(`That would be ${frames} frames; the most is ${MAX_ANIMATION_FRAMES}. Choose a shorter part or fewer frames per second.`)
    }
    const anim = this.pets.animations.insert({
      id: randomUUID(),
      petId,
      mediaId: media.id,
      name: req.name,
      source: 'video',
      approved: false,
      paramsJson: JSON.stringify(req),
    })
    this.notify.pet(petId)
    void this.runVideo(anim.id).catch(() => {})
    return anim.id
  }

  private async runVideo(animId: string): Promise<void> {
    const anim = this.requireAnimation(animId)
    const req = parseVideoRequest(anim.paramsJson)
    const media = anim.mediaId ? this.pets.media.get(anim.mediaId) : undefined
    await this.run(anim, `Making "${anim.name}" from video`, async (job, outDir) => {
      if (!req) throw new Error("This animation's settings are missing. Make it again from the video.")
      if (!media) throw new Error('The video this animation was made from has been deleted. Add the video again to remake it.')
      return this.processing.runJob<{ manifest: Manifest }>(job, 'process_video', {
        input: this.pets.files.storedPath(media.petId, media.storedFile),
        outDir,
        start: req.start,
        end: req.end,
        fps: req.fps,
        maxFrames: MAX_ANIMATION_FRAMES,
        subject: req.subject,
        stabilize: req.stabilize,
        lockGround: req.lockGround,
        normalizeScale: req.stabilize,
        autoLoop: req.autoLoop,
        outputSide: OUTPUT_SIDE,
      })
    })
  }

  // ---- imports -------------------------------------------------------------------------------

  /** Import an animated GIF/WebP/PNG, a sprite sheet, or numbered frame images. */
  async importFiles(petId: string, req: AnimationImportRequest): Promise<string> {
    this.pets.require(petId)
    let mediaId: string | null = null
    let params: ImportParams
    if (req.kind === 'frames') {
      if (req.paths.length < 2) throw new Error('Choose at least two frame images.')
      params = { kind: 'frames', fps: req.fps ?? 12, removeBackground: req.removeBackground, originName: `${req.paths.length} frame images` }
    } else {
      if (req.paths.length !== 1) throw new Error('Choose one file.')
      if (req.kind === 'spritesheet' && (!req.columns || !req.rows)) throw new Error('Enter how many columns and rows the sprite sheet has.')
      const media = await this.importSource(petId, req.paths[0] as string, req.kind)
      mediaId = media.id
      params = {
        kind: req.kind,
        fps: req.kind === 'spritesheet' ? (req.fps ?? 12) : req.fps,
        columns: req.columns,
        rows: req.rows,
        frameCount: req.frameCount,
        removeBackground: req.removeBackground,
        originName: req.kind === 'spritesheet' ? `${media.originalName} (sprite sheet)` : media.originalName,
      }
    }
    // Frame images are copied before anything is stored, so a bad file is reported straight away.
    const staged = req.kind === 'frames' ? await this.stageFrameFiles(petId, req.paths) : null
    const anim = this.pets.animations.insert({
      id: randomUUID(),
      petId,
      mediaId,
      name: req.name,
      source: 'import',
      approved: false,
      paramsJson: JSON.stringify(params),
    })
    this.notify.pet(petId)
    void this.runImport(anim.id, staged).catch(() => {})
    return anim.id
  }

  /** Frames decoded in the app (a transparent WebM), as PNG files. */
  async importFrameData(petId: string, data: FrameDataImport): Promise<string> {
    this.pets.require(petId)
    for (const f of data.frames) {
      if (!Buffer.from(f.buffer, f.byteOffset, Math.min(8, f.byteLength)).equals(PNG_SIGNATURE)) throw new Error('A frame is not a PNG image.')
    }
    const dir = this.pets.files.tempDir(petId)
    await this.pets.files.ensureDir(dir)
    const files: string[] = []
    try {
      for (const [i, f] of data.frames.entries()) {
        const file = join(dir, `frame_${String(i).padStart(4, '0')}.png`)
        await writeFile(file, f)
        files.push(file)
      }
    } catch (err) {
      await this.pets.files.removeDir(dir)
      throw err
    }
    const params: ImportParams = {
      kind: 'frame-data',
      fps: data.fps,
      removeBackground: false,
      originName: data.originName ? `${data.originName} (transparent video)` : 'Transparent video',
    }
    const anim = this.pets.animations.insert({
      id: randomUUID(),
      petId,
      mediaId: null,
      name: data.name,
      source: 'import',
      approved: false,
      paramsJson: JSON.stringify(params),
    })
    this.notify.pet(petId)
    void this.runImport(anim.id, { dir, files }).catch(() => {})
    return anim.id
  }

  /**
   * Import what an AI tool made from the pet's own photo: two or more frame images already in the
   * pet's temporary folder (which this takes over), or one animated image. The animation is marked
   * "generated" and, like every import, waits for the user's approval.
   */
  async importGenerated(
    petId: string,
    result: { dir: string; files: string[] },
    opts: { name: string; fps: number; removeBackground: boolean; originName: string },
  ): Promise<string> {
    this.pets.require(petId)
    let mediaId: string | null = null
    let staged: { dir: string; files: string[] } | null = null
    let params: ImportParams
    try {
      if (result.files.length >= 2) {
        for (const f of result.files) {
          const sniffed = await sniffFile(f)
          if (sniffed?.type !== 'photo') throw new ImportError('wrong_type', 'The tool returned something that isn’t a PNG, WebP or JPG image.')
        }
        staged = result
        params = { kind: 'frames', fps: opts.fps, removeBackground: opts.removeBackground, originName: opts.originName }
      } else if (result.files.length === 1) {
        const media = await this.importSource(petId, result.files[0] as string, 'animated')
        mediaId = media.id
        params = { kind: 'animated', fps: null, removeBackground: opts.removeBackground, originName: opts.originName }
        await this.pets.files.removeDir(result.dir).catch(() => {})
      } else {
        throw new Error('The tool finished without making any images.')
      }
    } catch (err) {
      await this.pets.files.removeDir(result.dir).catch(() => {})
      throw err
    }
    const anim = this.pets.animations.insert({
      id: randomUUID(),
      petId,
      mediaId,
      name: opts.name,
      source: 'generated',
      approved: false,
      paramsJson: JSON.stringify(params),
    })
    this.notify.pet(petId)
    void this.runImport(anim.id, staged).catch(() => {})
    return anim.id
  }

  private async importSource(petId: string, source: string, kind: 'animated' | 'spritesheet'): Promise<MediaRecord> {
    const files = this.pets.files
    const imported = await files.importOriginal(petId, source, kind === 'animated' ? ['animated'] : ['photo'])
    if (kind === 'spritesheet' && !['.png', '.webp'].includes(imported.sniffed.ext)) {
      await files.removeStored(petId, imported.storedFile)
      throw new ImportError('wrong_type', 'Sprite sheets must be PNG or WebP images.')
    }
    const existing = this.pets.media.findBySha(petId, imported.sha256)
    if (existing) {
      // The same file was imported before: reuse that copy.
      await files.removeStored(petId, imported.storedFile)
      return existing
    }
    return this.pets.media.insert({
      id: imported.mediaId,
      petId,
      kind: 'animation',
      originalName: imported.originalName,
      storedFile: imported.storedFile,
      sha256: imported.sha256,
      bytes: imported.bytes,
      width: null,
      height: null,
      durationMs: null,
    })
  }

  private async stageFrameFiles(petId: string, paths: string[]): Promise<{ dir: string; files: string[] }> {
    const dir = this.pets.files.tempDir(petId)
    await this.pets.files.ensureDir(dir)
    const files: string[] = []
    try {
      for (const [i, source] of paths.entries()) {
        if (!isAbsolute(source)) throw new ImportError('invalid_path', 'A frame image could not be opened.')
        const name = basename(source)
        const info = await stat(source).catch(() => null)
        if (!info?.isFile()) throw new ImportError('missing', `"${name}" could not be found.`)
        if (info.size > LIMITS.photoBytes) throw new ImportError('too_large', `"${name}" is too large for a frame.`)
        const sniffed = await sniffFile(source)
        if (sniffed?.type !== 'photo') throw new ImportError('wrong_type', `"${name}" isn't a PNG, WebP or JPG image.`)
        const file = join(dir, `frame_${String(i).padStart(4, '0')}${sniffed.ext}`)
        await copyFile(source, file)
        files.push(file)
      }
    } catch (err) {
      await this.pets.files.removeDir(dir)
      throw err
    }
    return { dir, files }
  }

  private async runImport(animId: string, staged: { dir: string; files: string[] } | null): Promise<void> {
    const anim = this.requireAnimation(animId)
    const params = parseImportParams(anim.paramsJson)
    const media = anim.mediaId ? this.pets.media.get(anim.mediaId) : undefined
    try {
      await this.run(anim, `Importing "${anim.name}"`, async (job, outDir) => {
        if (!params) throw new Error("This animation's settings are missing. Import it again.")
        const common = { outDir, removeBackground: params.removeBackground, outputSide: OUTPUT_SIDE, ...(params.fps ? { fps: params.fps } : {}) }
        if (params.kind === 'frames' || params.kind === 'frame-data') {
          if (!staged) throw new Error('The frames are no longer available. Import them again.')
          return this.processing.runJob<{ manifest: Manifest }>(job, 'import_frames', { ...common, files: staged.files })
        }
        if (!media) throw new Error('The imported file has been deleted. Import it again.')
        const input = this.pets.files.storedPath(media.petId, media.storedFile)
        if (params.kind === 'spritesheet') {
          return this.processing.runJob<{ manifest: Manifest }>(job, 'import_spritesheet', {
            ...common,
            input,
            columns: params.columns,
            rows: params.rows,
            ...(params.frameCount ? { frameCount: params.frameCount } : {}),
          })
        }
        return this.processing.runJob<{ manifest: Manifest }>(job, 'import_animated', { ...common, input })
      })
    } finally {
      if (staged) await this.pets.files.removeDir(staged.dir).catch(() => {})
    }
  }

  /** Run one job that writes an animation folder, and record the result. */
  private async run(
    anim: AnimationRecord,
    title: string,
    work: (job: ReturnType<ProcessingService['startJob']>, outDir: string) => Promise<{ manifest: Manifest }>,
  ): Promise<void> {
    const job = this.processing.startJob(anim.petId, anim.source === 'video' ? 'video' : 'import', anim.id, title)
    this.pets.animations.update(anim.id, { status: 'pending', error: null })
    this.notify.pet(anim.petId)
    const dir = this.pets.files.animationDir(anim.petId, anim.id)
    try {
      // Start from an empty folder so frames from an earlier attempt can't mix in.
      await this.pets.files.removeDir(dir)
      await this.pets.files.ensureDir(dir)
      const { manifest: m } = await work(job, dir)
      if (!this.pets.animations.get(anim.id)) return
      this.pets.animations.update(anim.id, {
        status: 'ready',
        error: null,
        frameCount: m.frameCount,
        fps: Math.min(60, Math.max(1, m.fps)),
        width: m.width,
        height: m.height,
        anchorX: m.anchorX,
        groundY: m.groundY,
        trimStart: 0,
        trimEnd: 0,
      })
    } catch (err) {
      this.processing.failJob(job, err)
      if (this.pets.animations.get(anim.id)) this.pets.animations.update(anim.id, { status: 'failed', error: friendly(err) })
      this.log.warn('Animation processing failed', { source: anim.source, reason: friendly(err) })
      throw err
    } finally {
      this.notify.pet(anim.petId)
    }
  }

  // ---- editing -------------------------------------------------------------------------------

  update(animId: string, patch: AnimationPatch): string {
    const a = this.requireAnimation(animId)
    if (patch.approved && a.status !== 'ready') throw new Error('Wait until the animation is ready before approving it.')
    if (patch.trimStart !== undefined || patch.trimEnd !== undefined) {
      if (a.status !== 'ready') throw new Error('Wait until the animation is ready before trimming it.')
      const problem = checkTrim(a.frameCount, patch.trimStart ?? a.trimStart, patch.trimEnd ?? a.trimEnd)
      if (problem) throw new Error(problem)
    }
    this.pets.animations.update(animId, patch)
    return a.petId
  }

  /** Throws (with a message for the user) unless a failed animation can be made again. */
  assertRetryable(animId: string): AnimationRecord {
    const a = this.requireAnimation(animId)
    // A finished animation is never re-made in place: that could replace frames the user approved.
    if (a.status !== 'failed') throw new Error('Only an animation that failed can be tried again.')
    if (a.source === 'import') {
      const params = parseImportParams(a.paramsJson)
      if (!params || params.kind === 'frames' || params.kind === 'frame-data') {
        throw new Error('Frames are not kept after importing. Import them again to try once more.')
      }
    } else if (a.source !== 'video') {
      throw new Error("This animation can't be made again here.")
    }
    return a
  }

  async retry(animId: string): Promise<void> {
    const a = this.assertRetryable(animId)
    if (a.source === 'video') return this.runVideo(animId)
    return this.runImport(animId, null)
  }

  /** Delete an animation and its frames. A video it came from is kept; an imported file only used by it is removed. */
  async delete(animId: string): Promise<string> {
    const a = this.requireAnimation(animId)
    await this.processing.cancelForTarget(a.id)
    this.pets.animations.delete(a.id)
    await this.pets.files.removeDir(this.pets.files.animationDir(a.petId, a.id))
    if (a.mediaId) {
      const media = this.pets.media.get(a.mediaId)
      const stillUsed = this.pets.animations.listForPet(a.petId).some((x) => x.mediaId === a.mediaId)
      if (media && media.kind === 'animation' && !stillUsed) {
        this.pets.media.delete(media.id)
        await this.pets.files.removeStored(a.petId, media.storedFile)
      }
    }
    this.notify.pet(a.petId)
    return a.petId
  }

  requireAnimation(animId: string): AnimationRecord {
    const a = this.pets.animations.get(animId)
    if (!a) throw new Error('That animation no longer exists.')
    return a
  }
}
