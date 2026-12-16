import { randomUUID } from 'node:crypto'
import { copyFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readPngSize } from '@mypet/desktop-overlay'
import type { PoseRecord } from '@mypet/database'
import type { AddMediaResult, CropRect, EngineStatus, JobInfo, JobKind } from '@mypet/shared-types'
import type { Logger } from '../logger'
import { isCancelled, WorkerJobError, type WorkerClient } from '../worker/worker-client'
import { convertHeicWithWindows, ImportError, type MediaType } from './pet-files'
import type { PetService } from './pet-service'

export interface PoseEdit {
  softness?: number
  edgeShift?: number
  keep?: number[] | null
}

interface SegmentResult {
  width: number
  height: number
  components: { id: number; x: number; y: number; width: number; height: number; area: number }[]
  cutout: { width: number; height: number }
}

const MAX_JOBS_KEPT = 40
const MAX_MASK_BYTES = 40 * 1024 * 1024

/**
 * Runs processing jobs (through the local worker) and keeps the pet library in step with their
 * results. Every job is visible to the UI with progress, and can be cancelled or retried.
 */
export class ProcessingService {
  private readonly list: JobInfo[] = []
  private readonly workerIds = new Map<string, string>()
  private readonly pending = new Map<string, Promise<unknown>>()

  constructor(
    private readonly pets: PetService,
    private readonly worker: WorkerClient,
    private readonly log: Logger,
    private readonly notify: { jobs: (jobs: JobInfo[]) => void; pet: (petId: string) => void },
  ) {}

  jobs(): JobInfo[] {
    return this.list.map((j) => ({ ...j }))
  }

  cancel(jobId: string): void {
    const wid = this.workerIds.get(jobId)
    if (wid) this.worker.cancel(wid)
  }

  /** Stop the jobs working on one pose or animation and wait (briefly) until they have stopped. */
  async cancelForTarget(targetId: string, waitMs = 5000): Promise<void> {
    await this.cancelWhere((j) => j.targetId === targetId, waitMs)
  }

  /** Stop everything queued or running for a pet and wait (briefly) until it has stopped. */
  async cancelForPet(petId: string, waitMs = 5000): Promise<void> {
    await this.cancelWhere((j) => j.petId === petId, waitMs)
  }

  private async cancelWhere(match: (j: JobInfo) => boolean, waitMs: number): Promise<void> {
    const waits: Promise<unknown>[] = []
    for (const j of this.list) {
      if (!match(j) || (j.status !== 'queued' && j.status !== 'running')) continue
      const p = this.pending.get(j.id)
      if (p) waits.push(p.catch(() => undefined))
      this.cancel(j.id)
    }
    if (!waits.length) return
    await Promise.race([Promise.allSettled(waits), new Promise((r) => setTimeout(r, waitMs))])
  }

  async engineStatus(): Promise<EngineStatus> {
    try {
      const r = await this.worker.run<Record<string, unknown>>('hello', {}).promise
      const present = r.modelPresent === true
      return {
        available: present,
        message: present
          ? 'Background removal runs on this computer. Your photos are not uploaded anywhere.'
          : 'The background removal model is missing. Reinstall MyPet Desktop to restore it.',
        details: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])),
      }
    } catch (err) {
      return { available: false, message: err instanceof Error ? err.message : String(err), details: {} }
    }
  }

  // ---- job plumbing ----------------------------------------------------------------------

  /** @internal Used by the animation service too. */
  startJob(petId: string, kind: JobKind, targetId: string | null, title: string): JobInfo {
    const job: JobInfo = {
      id: randomUUID(),
      petId,
      kind,
      targetId,
      title,
      status: 'queued',
      progress: 0,
      stage: 'Waiting',
      error: null,
      createdAt: new Date().toISOString(),
    }
    this.list.push(job)
    while (this.list.length > MAX_JOBS_KEPT) {
      const i = this.list.findIndex((j) => j.status !== 'queued' && j.status !== 'running')
      if (i < 0) break
      this.list.splice(i, 1)
    }
    this.emit()
    return job
  }

  /** @internal Used by the animation service too. */
  async runJob<T>(job: JobInfo, op: string, params: Record<string, unknown>): Promise<T> {
    let lastEmit = 0
    const handle = this.worker.run<T>(op, params, {
      onProgress: (progress, stage) => {
        job.status = 'running'
        job.progress = progress
        job.stage = stage
        const now = Date.now()
        if (now - lastEmit > 150) {
          lastEmit = now
          this.emit()
        }
      },
    })
    this.workerIds.set(job.id, handle.id)
    this.pending.set(job.id, handle.promise)
    try {
      const result = await handle.promise
      job.status = 'done'
      job.progress = 1
      job.stage = 'Done'
      return result
    } catch (err) {
      job.status = isCancelled(err) ? 'cancelled' : 'failed'
      job.error = friendly(err)
      throw err
    } finally {
      this.workerIds.delete(job.id)
      this.pending.delete(job.id)
      this.emit()
    }
  }

  /** @internal Mark a job failed when the work stopped before or outside the worker. */
  failJob(job: JobInfo, err: unknown): void {
    if (job.status === 'queued' || job.status === 'running') {
      job.status = isCancelled(err) ? 'cancelled' : 'failed'
      job.error = friendly(err)
      this.emit()
    }
  }

  private emit(): void {
    this.notify.jobs(this.jobs())
  }

  // ---- photos ------------------------------------------------------------------------------

  /** Copy photos into the pet's folder and start removing their backgrounds. Returns quickly. */
  async addPhotos(petId: string, paths: string[]): Promise<AddMediaResult> {
    this.pets.require(petId)
    const problems: string[] = []
    let added = 0
    for (const source of paths.slice(0, 50)) {
      try {
        await this.addPhoto(petId, source)
        added++
      } catch (err) {
        problems.push(friendly(err))
      }
    }
    if (paths.length > 50) problems.push('Only the first 50 files were added. Add the rest in another go.')
    if (added) this.notify.pet(petId)
    return { added, problems }
  }

  private async addPhoto(petId: string, source: string, replacePoseId?: string): Promise<void> {
    const files = this.pets.files
    const allowed: MediaType[] = process.platform === 'win32' ? ['photo', 'heic'] : ['photo']
    const imported = await files.importOriginal(petId, source, allowed)
    const dupe = this.pets.media.findBySha(petId, imported.sha256)
    if (dupe && !replacePoseId) {
      await files.removeStored(petId, imported.storedFile)
      throw new ImportError('duplicate', `"${imported.originalName}" is already one of this pet's photos.`)
    }
    if (imported.sniffed.type === 'heic') {
      const converted = `${imported.storedFile}.converted.png`
      try {
        await convertHeicWithWindows(files.storedPath(petId, imported.storedFile), files.storedPath(petId, converted))
      } catch (err) {
        await files.removeStored(petId, imported.storedFile)
        throw err
      }
    }
    const media = this.pets.media.insert({
      id: imported.mediaId,
      petId,
      kind: 'photo',
      originalName: imported.originalName,
      storedFile: imported.storedFile,
      sha256: imported.sha256,
      bytes: imported.bytes,
      width: null,
      height: null,
      durationMs: null,
    })
    let pose: PoseRecord
    if (replacePoseId) {
      pose = this.pets.poses.update(replacePoseId, { mediaId: media.id, status: 'pending', error: null, cropJson: null, keepJson: null })
    } else {
      pose = this.pets.poses.insert({ id: randomUUID(), petId, mediaId: media.id })
      const pet = this.pets.require(petId)
      if (!pet.mainPoseId) this.pets.pets.update(petId, { mainPoseId: pose.id, profilePoseId: pet.profilePoseId ?? pose.id })
    }
    void this.segment(pose.id).catch(() => {})
  }

  private inputFor(pose: PoseRecord): string {
    const media = pose.mediaId ? this.pets.media.get(pose.mediaId) : undefined
    if (!media) throw new ImportError('missing', "This photo's original file is missing. Delete it and add the photo again.")
    const stored = this.pets.files.storedPath(pose.petId, media.storedFile)
    return /\.(heic|avif)$/i.test(media.storedFile) ? `${stored}.converted.png` : stored
  }

  /** Remove the background from a pose's photo (again). */
  async segment(poseId: string): Promise<void> {
    const pose = this.requirePose(poseId)
    const job = this.startJob(pose.petId, 'photo', pose.id, 'Removing the background')
    this.pets.poses.update(pose.id, { status: 'pending', error: null })
    this.notify.pet(pose.petId)
    try {
      const dir = this.pets.files.poseDir(pose.petId, pose.id)
      await this.pets.files.ensureDir(dir)
      const crop = pose.cropJson ? (JSON.parse(pose.cropJson) as CropRect) : null
      const r = await this.runJob<SegmentResult>(job, 'segment_photo', {
        input: this.inputFor(pose),
        outDir: dir,
        crop,
        softness: pose.softness,
        edgeShift: pose.edgeShift,
        keep: null,
      })
      // Two animals? Keep the biggest by default; the user can pick another in the editor.
      const keep = r.components.length > 1 ? [0] : null
      let cutout = r.cutout
      if (keep) cutout = (await this.composeNow(pose, { keep }, job)).cutout
      this.pets.poses.update(pose.id, {
        status: 'ready',
        error: null,
        sourceW: r.width,
        sourceH: r.height,
        cutoutW: cutout.width,
        cutoutH: cutout.height,
        keepJson: keep ? JSON.stringify(keep) : null,
        componentsJson: JSON.stringify(r.components),
      })
      if (pose.mediaId) this.pets.media.update(pose.mediaId, { width: r.width, height: r.height })
    } catch (err) {
      if (this.pets.poses.get(pose.id)) this.pets.poses.update(pose.id, { status: 'failed', error: friendly(err) })
      this.log.warn('Background removal failed', { code: err instanceof WorkerJobError ? err.code : 'error' })
      throw err
    } finally {
      this.notify.pet(pose.petId)
    }
  }

  private async composeNow(pose: PoseRecord, edit: PoseEdit, job: JobInfo): Promise<{ cutout: { width: number; height: number }; components: unknown[] }> {
    return this.worker.run<{ cutout: { width: number; height: number }; components: unknown[] }>('compose', {
      dir: this.pets.files.poseDir(pose.petId, pose.id),
      softness: edit.softness ?? pose.softness,
      edgeShift: edit.edgeShift ?? pose.edgeShift,
      keep: edit.keep === undefined ? parseKeep(pose.keepJson) : edit.keep,
    }).promise.catch((err) => {
      job.error = friendly(err)
      throw err
    })
  }

  /** Re-make the cut-out with new edge settings or a different animal selection. */
  async editPose(poseId: string, edit: PoseEdit): Promise<void> {
    const pose = this.requireReadyPose(poseId)
    const job = this.startJob(pose.petId, 'edit', pose.id, 'Updating the cut-out')
    const r = await this.runJob<{ cutout: { width: number; height: number }; components: unknown[] }>(job, 'compose', {
      dir: this.pets.files.poseDir(pose.petId, pose.id),
      softness: edit.softness ?? pose.softness,
      edgeShift: edit.edgeShift ?? pose.edgeShift,
      keep: edit.keep === undefined ? parseKeep(pose.keepJson) : edit.keep,
    })
    this.pets.poses.update(pose.id, {
      softness: edit.softness ?? pose.softness,
      edgeShift: edit.edgeShift ?? pose.edgeShift,
      keepJson: edit.keep === undefined ? pose.keepJson : edit.keep ? JSON.stringify(edit.keep) : null,
      cutoutW: r.cutout.width,
      cutoutH: r.cutout.height,
      componentsJson: JSON.stringify(r.components),
    })
    this.notify.pet(pose.petId)
  }

  /** Save a mask painted in the background editor, then rebuild the cut-out from it. */
  async saveMask(poseId: string, png: Uint8Array): Promise<void> {
    const pose = this.requireReadyPose(poseId)
    if (png.byteLength > MAX_MASK_BYTES) throw new Error('The edited mask is too large.')
    const size = readPngSize(png)
    if (!size || size.width !== pose.sourceW || size.height !== pose.sourceH) {
      throw new Error("The edited mask doesn't match the photo. Reopen the editor and try again.")
    }
    const dir = this.pets.files.poseDir(pose.petId, pose.id)
    const tmp = join(dir, `mask.${randomUUID()}.part`)
    await writeFile(tmp, png)
    await rename(tmp, join(dir, 'mask.png'))
    // A hand-edited mask already says exactly what to keep: no automatic animal selection.
    await this.editPose(poseId, { keep: null })
  }

  /** Throw away manual edits and go back to the automatic result. */
  async resetMask(poseId: string): Promise<void> {
    const pose = this.requireReadyPose(poseId)
    const dir = this.pets.files.poseDir(pose.petId, pose.id)
    await copyFile(join(dir, 'mask_auto.png'), join(dir, 'mask.png'))
    const comps = JSON.parse(pose.componentsJson ?? '[]') as unknown[]
    await this.editPose(poseId, { keep: comps.length > 1 ? [0] : null, softness: 1, edgeShift: 0 })
  }

  async cropPose(poseId: string, crop: CropRect | null): Promise<void> {
    const pose = this.requirePose(poseId)
    this.pets.poses.update(pose.id, { cropJson: crop ? JSON.stringify(crop) : null, keepJson: null })
    await this.segment(poseId)
  }

  async retry(poseId: string): Promise<void> {
    await this.segment(poseId)
  }

  /** Use a different photo for an existing pose (its behaviour assignments are kept). */
  async replacePose(poseId: string, source: string): Promise<void> {
    const pose = this.requirePose(poseId)
    await this.addPhoto(pose.petId, source, pose.id)
    this.notify.pet(pose.petId)
  }

  /** Delete a pose and the app's copy of its photo. The user's own file elsewhere is untouched. */
  async deletePose(poseId: string): Promise<void> {
    const pose = this.requirePose(poseId)
    for (const j of this.list) if (j.targetId === poseId && (j.status === 'queued' || j.status === 'running')) this.cancel(j.id)
    this.pets.poses.delete(pose.id)
    await this.pets.files.removeDir(this.pets.files.poseDir(pose.petId, pose.id))
    if (pose.mediaId) {
      const media = this.pets.media.get(pose.mediaId)
      const stillUsed =
        this.pets.poses.listForPet(pose.petId).some((p) => p.mediaId === pose.mediaId) ||
        this.pets.animations.listForPet(pose.petId).some((a) => a.mediaId === pose.mediaId)
      if (media && !stillUsed) {
        this.pets.media.delete(media.id)
        await this.pets.files.removeStored(pose.petId, media.storedFile)
        await this.pets.files.removeStored(pose.petId, `${media.storedFile}.converted.png`)
      }
    }
    const pet = this.pets.require(pose.petId)
    if (!pet.mainPoseId) {
      const next = this.pets.poses.listForPet(pose.petId).find((p) => p.status === 'ready')
      if (next) this.pets.pets.update(pose.petId, { mainPoseId: next.id })
    }
    this.notify.pet(pose.petId)
  }

  // ---- helpers -----------------------------------------------------------------------------

  requirePose(poseId: string): PoseRecord {
    const pose = this.pets.poses.get(poseId)
    if (!pose) throw new Error('That photo no longer exists.')
    return pose
  }

  private requireReadyPose(poseId: string): PoseRecord {
    const pose = this.requirePose(poseId)
    if (pose.status !== 'ready') throw new Error('Wait until the background has been removed.')
    return pose
  }
}

function parseKeep(json: string | null): number[] | null {
  if (!json) return null
  try {
    const v = JSON.parse(json) as unknown
    return Array.isArray(v) && v.every((n) => Number.isInteger(n)) ? (v as number[]) : null
  } catch {
    return null
  }
}

export function friendly(err: unknown): string {
  if (err instanceof WorkerJobError || err instanceof ImportError) return err.message
  if (err instanceof Error) return err.message
  return String(err)
}
