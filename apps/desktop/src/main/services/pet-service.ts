import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import {
  AnimationRepository,
  BehaviorRepository,
  duplicatePetRows,
  MediaRepository,
  PetRepository,
  PoseRepository,
  type AnimationRecord,
  type MediaRecord,
  type PetRecord,
  type PoseRecord,
} from '@mypet/database'
import { BASE_PET_HEIGHT, modelBox } from '@mypet/desktop-overlay'
import {
  APP_CONFIG,
  BEHAVIORS,
  DEFAULT_PET_BEHAVIOR,
  DEFAULT_PROFILE,
  movementOf,
  PetBehaviorSettingsSchema,
  type AnimationInfo,
  type Behavior,
  type BehaviorAssignment,
  type Facing,
  type LoopMode,
  type MediaInfo,
  type PetBehaviorSettings,
  type SoundEvent,
  type PetDetail,
  type PetProfile,
  type PetProfilePatch,
  type PetSummary,
  type PhotoComponent,
  type PoseInfo,
  type VisualAsset,
  type VisualKind,
  type VisualModel,
} from '@mypet/shared-types'
import type { BuiltinPet } from '../builtin-pets'
import { ImportError, type PetFiles } from './pet-files'
import { parseImportParams, parseVideoMeta, parseVideoRequest } from './animation-meta'

export interface PetVisual {
  pet: PetRecord
  model: VisualModel
}

/** Lying and sleeping photos are wide and flat: show them shorter than a standing photo by default. */
const LABEL_HEIGHT: Partial<Record<Behavior, number>> = { lie: 0.62, sleep: 0.6, roll: 0.6, sit: 1, stretch: 0.8 }

const asset = (petId: string, ...parts: string[]): string => `${APP_CONFIG.assetProtocol}://pets/${petId}/${parts.join('/')}`
const stamp = (iso: string): string => `?v=${Date.parse(iso) || 0}`

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

function parseCrop(text: string | null): PoseInfo['crop'] {
  const c = parseJson<PoseInfo['crop']>(text, null)
  return c && [c.x, c.y, c.width, c.height].every((n) => typeof n === 'number' && Number.isFinite(n)) ? c : null
}

/**
 * The pet library: profiles, their photos (poses) and animations, and what the desktop window
 * should draw for each pet. File processing lives in ProcessingService.
 */
export class PetService {
  readonly pets: PetRepository
  readonly media: MediaRepository
  readonly poses: PoseRepository
  readonly animations: AnimationRepository
  readonly behaviors: BehaviorRepository
  private readonly builtins: Map<string, BuiltinPet>

  constructor(
    private readonly db: Database.Database,
    builtins: BuiltinPet[],
    readonly files: PetFiles,
  ) {
    this.pets = new PetRepository(db)
    this.media = new MediaRepository(db)
    this.poses = new PoseRepository(db)
    this.animations = new AnimationRepository(db)
    this.behaviors = new BehaviorRepository(db)
    this.builtins = new Map(builtins.map((b) => [b.manifest.key, b]))
  }

  /** Make sure each bundled sample pet has a library entry. Never activates it. */
  seedBuiltins(): void {
    for (const b of this.builtins.values()) {
      if (!this.pets.getByBuiltinKey(b.manifest.key)) {
        this.pets.insert({
          id: randomUUID(),
          name: b.manifest.name,
          species: b.manifest.species,
          origin: 'builtin',
          builtinKey: b.manifest.key,
          notes: b.manifest.note,
        })
      }
    }
  }

  /** Jobs interrupted by a crash or power cut can be retried from the pet's page. */
  recoverInterrupted(): number {
    const msg = 'Processing was interrupted when the app closed. Choose Retry to try again.'
    return this.poses.failInterrupted(msg) + this.animations.failInterrupted(msg)
  }

  get(id: string): PetRecord | undefined {
    return this.pets.get(id)
  }

  require(id: string): PetRecord {
    const pet = this.pets.get(id)
    if (!pet) throw new Error('That pet no longer exists.')
    return pet
  }

  // ---- reading -----------------------------------------------------------------------------

  list(): PetSummary[] {
    return this.pets
      .list()
      .map((p) => this.summarize(p))
      .filter((p): p is PetSummary => p !== null)
  }

  private summarize(p: PetRecord): PetSummary | null {
    if (p.origin === 'builtin') {
      const b = p.builtinKey ? this.builtins.get(p.builtinKey) : undefined
      if (!b) return null
      return {
        id: p.id,
        name: p.name,
        species: p.species,
        origin: p.origin,
        isActive: p.isActive,
        isHidden: p.isHidden,
        previewUrl: this.builtinUrl(b),
        ready: true,
        processing: false,
        visualKind: 'sample',
        poseCount: 1,
        animationCount: 0,
        note: p.notes,
        createdAt: p.createdAt,
      }
    }
    const poses = this.poses.listForPet(p.id)
    const anims = this.animations.listForPet(p.id)
    const ready = poses.filter((x) => x.status === 'ready')
    const readyAnims = anims.filter((a) => a.status === 'ready' && a.approved)
    const preview = this.previewPose(p, ready)
    return {
      id: p.id,
      name: p.name,
      species: p.species,
      origin: p.origin,
      isActive: p.isActive,
      isHidden: p.isHidden,
      previewUrl: preview ? asset(p.id, 'poses', preview.id, 'cutout.png') + stamp(preview.updatedAt) : null,
      ready: ready.length + readyAnims.length > 0,
      processing: poses.some((x) => x.status === 'pending') || anims.some((a) => a.status === 'pending'),
      visualKind: this.visualKind(p, readyAnims),
      poseCount: ready.length,
      animationCount: readyAnims.length,
      note: p.notes,
      createdAt: p.createdAt,
    }
  }

  private previewPose(p: PetRecord, ready: PoseRecord[]): PoseRecord | undefined {
    return ready.find((x) => x.id === p.profilePoseId) ?? ready.find((x) => x.id === p.mainPoseId) ?? ready[0]
  }

  private visualKind(p: PetRecord, readyAnims: AnimationRecord[]): VisualKind {
    if (p.origin === 'builtin') return 'sample'
    if (readyAnims.some((a) => a.source === 'generated')) return 'ai-generated'
    if (readyAnims.length) return 'video'
    return this.behaviorSettings(p).photoMotion === 'static' ? 'static-photo' : 'simulated-photo'
  }

  behaviorSettings(p: PetRecord): PetBehaviorSettings {
    const stored = parseJson<Record<string, unknown>>(p.behaviorJson, {})
    const merged = { ...DEFAULT_PET_BEHAVIOR, ...stored }
    const parsed = PetBehaviorSettingsSchema.safeParse(merged)
    return parsed.success ? parsed.data : { ...DEFAULT_PET_BEHAVIOR }
  }

  profileOf(p: PetRecord): PetProfile {
    return {
      name: p.name,
      species: (p.species as PetProfile['species']) ?? DEFAULT_PROFILE.species,
      breed: p.breed,
      sex: (p.sex as PetProfile['sex']) ?? null,
      birthday: p.birthday,
      ageNote: p.ageNote,
      personality: (p.personality as PetProfile['personality']) ?? DEFAULT_PROFILE.personality,
      activityLevel: p.activityLevel,
      restingSpot: (p.restingSpot as PetProfile['restingSpot']) ?? DEFAULT_PROFILE.restingSpot,
      notes: p.origin === 'builtin' ? null : p.notes,
    }
  }

  detail(id: string): PetDetail {
    const p = this.require(id)
    const summary = this.summarize(p)
    const media = this.media.listForPet(id)
    const mediaById = new Map(media.map((m) => [m.id, m]))
    const poses = this.poses.listForPet(id).map((x) => this.poseInfo(p, x, mediaById.get(x.mediaId ?? '')))
    if (p.origin === 'builtin' && p.builtinKey) {
      const b = this.builtins.get(p.builtinKey)
      if (b) poses.push(this.builtinPose(p, b))
    }
    const animRecords = this.animations.listForPet(id)
    const animations = animRecords.map((a) => this.animationInfo(a, mediaById.get(a.mediaId ?? '')))
    const behaviors: Partial<Record<Behavior, BehaviorAssignment>> = {}
    for (const r of this.behaviors.listForPet(id)) {
      if ((BEHAVIORS as readonly string[]).includes(r.behavior)) behaviors[r.behavior as Behavior] = { kind: r.kind, id: r.assetId }
    }
    const settings = this.behaviorSettings(p)
    const model = this.visualModel(id)
    return {
      id: p.id,
      name: p.name,
      origin: p.origin,
      profile: this.profileOf(p),
      behavior: settings,
      visualKind: summary?.visualKind ?? 'static-photo',
      isActive: p.isActive,
      isHidden: p.isHidden,
      previewUrl: summary?.previewUrl ?? null,
      poses,
      animations,
      media: media.map((m) => this.mediaInfo(m, animRecords.filter((a) => a.mediaId === m.id).length)),
      behaviors,
      abilities: model ? (Object.keys(model.behaviors) as Behavior[]) : [],
      movement: model ? movementOf(model, settings) : 'stays',
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }
  }

  private poseInfo(p: PetRecord, x: PoseRecord, m: MediaRecord | undefined): PoseInfo {
    const ready = x.status === 'ready'
    const v = stamp(x.updatedAt)
    const dirUrl = (file: string): string => asset(p.id, 'poses', x.id, file) + v
    return {
      id: x.id,
      petId: p.id,
      label: (x.label as Behavior | null) ?? null,
      facing: x.facing as Facing,
      status: x.status,
      error: x.error,
      isMain: p.mainPoseId === x.id,
      isProfile: p.profilePoseId === x.id,
      cutoutUrl: ready ? dirUrl('cutout.png') : null,
      thumbUrl: ready ? dirUrl('thumb.png') : null,
      sourceUrl: x.sourceW > 0 ? dirUrl('source.png') : null,
      // With one of several animals selected, the editor starts from just that animal.
      maskUrl: x.sourceW > 0 ? dirUrl(x.keepJson ? 'mask_selected.png' : 'mask.png') : null,
      maskAutoUrl: x.sourceW > 0 ? dirUrl('mask_auto.png') : null,
      originalUrl: m ? this.originalUrl(m) : null,
      originalName: m?.originalName ?? null,
      crop: parseCrop(x.cropJson),
      cutoutWidth: x.cutoutW,
      cutoutHeight: x.cutoutH,
      sourceWidth: x.sourceW,
      sourceHeight: x.sourceH,
      softness: x.softness,
      edgeShift: x.edgeShift,
      keep: parseJson<number[] | null>(x.keepJson, null),
      components: parseJson<PhotoComponent[]>(x.componentsJson, []),
      scale: x.scale,
      createdAt: x.createdAt,
    }
  }

  private builtinUrl(b: BuiltinPet): string {
    return `${APP_CONFIG.assetProtocol}://builtin/${b.manifest.key}/${b.manifest.image}`
  }

  private builtinPose(p: PetRecord, b: BuiltinPet): PoseInfo {
    const url = this.builtinUrl(b)
    return {
      id: `builtin-${b.manifest.key}`,
      petId: p.id,
      label: 'idle',
      facing: 'front',
      status: 'ready',
      error: null,
      isMain: true,
      isProfile: true,
      cutoutUrl: url,
      thumbUrl: url,
      sourceUrl: null,
      maskUrl: null,
      maskAutoUrl: null,
      originalUrl: null,
      originalName: null,
      crop: null,
      cutoutWidth: b.imageSize.width,
      cutoutHeight: b.imageSize.height,
      sourceWidth: 0,
      sourceHeight: 0,
      softness: 0,
      edgeShift: 0,
      keep: null,
      components: [],
      scale: 1,
      createdAt: p.createdAt,
    }
  }

  /** Where an animation came from, in words (e.g. "walk.mp4, 2.0–5.5 s"). */
  private animationOrigin(a: AnimationRecord, media: MediaRecord | undefined): string | null {
    if (a.source === 'video') {
      const req = parseVideoRequest(a.paramsJson)
      const name = media?.originalName ?? 'a deleted video'
      return req ? `${name}, ${req.start.toFixed(1)}–${req.end.toFixed(1)} s` : name
    }
    if (a.source === 'import') return parseImportParams(a.paramsJson)?.originName ?? media?.originalName ?? null
    return null
  }

  animationInfo(a: AnimationRecord, media: MediaRecord | undefined = a.mediaId ? this.media.get(a.mediaId) : undefined): AnimationInfo {
    const ready = a.status === 'ready'
    const v = stamp(a.updatedAt)
    const frameUrls = ready
      ? Array.from({ length: a.frameCount }, (_, i) => asset(a.petId, 'animations', a.id, `frame_${String(i).padStart(4, '0')}.png`) + v)
      : []
    return {
      id: a.id,
      petId: a.petId,
      mediaId: a.mediaId,
      origin: this.animationOrigin(a, media),
      request: a.source === 'video' ? parseVideoRequest(a.paramsJson) : null,
      name: a.name,
      source: a.source,
      status: a.status,
      error: a.error,
      approved: a.approved,
      frameCount: a.frameCount,
      fps: a.fps,
      width: a.width,
      height: a.height,
      anchorX: a.anchorX,
      groundY: a.groundY,
      speed: a.speed,
      scale: a.scale,
      groundOffset: a.groundOffset,
      trimStart: a.trimStart,
      trimEnd: a.trimEnd,
      loopMode: a.loopMode,
      facing: a.facing as Facing,
      thumbUrl: ready ? asset(a.petId, 'animations', a.id, 'thumb.png') + v : null,
      frameUrls,
      createdAt: a.createdAt,
    }
  }

  private originalUrl(m: MediaRecord): string | null {
    const parts = m.storedFile.split(/[\\/]/)
    if (/\.(heic|avif)$/i.test(m.storedFile)) parts[parts.length - 1] += '.converted.png'
    return /\.(jpe?g|png|webp|heic|avif)$/i.test(m.storedFile) ? asset(m.petId, ...parts) : null
  }

  private mediaInfo(m: MediaRecord, usedBy: number): MediaInfo {
    const video = m.kind === 'video'
    const meta = video ? parseVideoMeta(m.metaJson) : null
    const playable = video && /\.(mp4|m4v|mov|webm)$/i.test(m.storedFile)
    const thumbs = meta?.thumbs.map((t) => ({ time: t.time, url: asset(m.petId, 'media', m.id, t.file) })) ?? []
    return {
      id: m.id,
      kind: m.kind,
      originalName: m.originalName,
      bytes: m.bytes,
      url: video ? (playable ? asset(m.petId, ...m.storedFile.split(/[\\/]/)) : null) : asset(m.petId, ...m.storedFile.split(/[\\/]/)),
      durationMs: m.durationMs,
      width: m.width,
      height: m.height,
      fps: meta?.fps ?? null,
      thumbs,
      thumbsStatus: video ? (meta?.thumbsStatus ?? 'pending') : null,
      playable,
      usedBy,
      createdAt: m.createdAt,
    }
  }

  // ---- what the desktop window draws ---------------------------------------------------------

  visualModel(id: string): VisualModel | null {
    const p = this.pets.get(id)
    if (!p) return null
    const settings = this.behaviorSettings(p)
    const assets: VisualAsset[] = []
    const behaviors: Partial<Record<Behavior, string>> = {}

    if (p.origin === 'builtin') {
      const b = p.builtinKey ? this.builtins.get(p.builtinKey) : undefined
      if (!b) return null
      assets.push({
        key: 'builtin',
        kind: 'pose',
        urls: [this.builtinUrl(b)],
        fps: 0,
        width: b.imageSize.width,
        height: b.imageSize.height,
        anchorX: b.imageSize.width / 2,
        groundY: b.imageSize.height,
        displayHeight: BASE_PET_HEIGHT,
        facing: 'front',
        loopMode: 'loop',
        speed: 1,
      })
      behaviors.idle = 'builtin'
    } else {
      const poses = this.poses.listForPet(id).filter((x) => x.status === 'ready' && x.cutoutW > 0)
      for (const x of poses) {
        const factor = LABEL_HEIGHT[(x.label ?? '') as Behavior] ?? 1
        assets.push({
          key: `pose:${x.id}`,
          kind: 'pose',
          urls: [asset(id, 'poses', x.id, 'cutout.png') + stamp(x.updatedAt)],
          fps: 0,
          width: x.cutoutW,
          height: x.cutoutH,
          anchorX: x.cutoutW / 2,
          groundY: x.cutoutH,
          displayHeight: BASE_PET_HEIGHT * factor * x.scale,
          facing: x.facing as Facing,
          loopMode: 'loop',
          speed: 1,
        })
      }
      for (const a of this.animations.listForPet(id)) {
        if (a.status !== 'ready' || !a.approved || a.frameCount < 1) continue
        const info = this.animationInfo(a)
        const start = Math.min(a.trimStart, a.frameCount - 1)
        const end = a.trimEnd > start ? Math.min(a.trimEnd, a.frameCount) : a.frameCount
        assets.push({
          key: `anim:${a.id}`,
          kind: 'animation',
          urls: info.frameUrls.slice(start, end),
          fps: a.fps,
          width: a.width,
          height: a.height,
          anchorX: a.anchorX,
          groundY: Math.max(1, a.groundY - a.groundOffset),
          displayHeight: BASE_PET_HEIGHT * a.scale,
          facing: a.facing as Facing,
          loopMode: a.loopMode as LoopMode,
          speed: a.speed,
        })
      }
      if (!assets.length) return null
      const keys = new Set(assets.map((a) => a.key))
      for (const r of this.behaviors.listForPet(id)) {
        const key = `${r.kind === 'pose' ? 'pose' : 'anim'}:${r.assetId}`
        if (keys.has(key) && (BEHAVIORS as readonly string[]).includes(r.behavior)) behaviors[r.behavior as Behavior] = key
      }
      // Unassigned behaviours fall back to a photo labelled with that behaviour (same pet only).
      for (const x of poses) {
        const label = x.label as Behavior | null
        if (label && !behaviors[label]) behaviors[label] = `pose:${x.id}`
      }
      if (!behaviors.idle) {
        const main = poses.find((x) => x.id === p.mainPoseId) ?? poses[0]
        behaviors.idle = main ? `pose:${main.id}` : (assets[0] as VisualAsset).key
      }
    }
    const defaultAsset = behaviors.idle ?? (assets[0] as VisualAsset).key
    return {
      assets,
      box: modelBox(assets),
      behaviors,
      defaultAsset,
      photoMotion: p.origin === 'builtin' ? 'breathing' : settings.photoMotion,
      allowMirror: settings.allowMirror,
    }
  }

  visual(id: string): PetVisual | null {
    const pet = this.pets.get(id)
    const model = pet ? this.visualModel(id) : null
    return pet && model ? { pet, model } : null
  }

  /** Pets that should be on the desktop now (active and not hidden), with their artwork. */
  activeVisuals(): PetVisual[] {
    return this.pets
      .listActive()
      .filter((p) => !p.isHidden)
      .map((p) => this.visual(p.id))
      .filter((v): v is PetVisual => v !== null)
  }

  /** The most recently activated pet that can be shown. */
  activeVisual(): PetVisual | null {
    const all = this.activeVisuals()
    return all[all.length - 1] ?? null
  }

  // ---- changes -----------------------------------------------------------------------------

  create(profile: PetProfile): PetRecord {
    return this.pets.insert({
      id: randomUUID(),
      name: profile.name,
      species: profile.species,
      origin: 'user',
      breed: profile.breed,
      sex: profile.sex,
      birthday: profile.birthday,
      ageNote: profile.ageNote,
      personality: profile.personality,
      activityLevel: profile.activityLevel,
      restingSpot: profile.restingSpot,
      notes: profile.notes,
    })
  }

  updateProfile(id: string, patch: PetProfilePatch): PetRecord {
    const p = this.require(id)
    if (p.origin === 'builtin' && patch.name !== undefined) throw new Error("Sample pets can't be renamed. Create your own pet instead.")
    return this.pets.update(id, patch)
  }

  updateBehavior(id: string, patch: Partial<PetBehaviorSettings>): PetRecord {
    const p = this.require(id)
    const next = PetBehaviorSettingsSchema.parse({ ...this.behaviorSettings(p), ...patch })
    return this.pets.update(id, { behaviorJson: JSON.stringify(next) })
  }

  setActive(id: string, active: boolean): void {
    if (active && !this.visual(id)) throw new Error('This pet has nothing to show yet. Add a photo first.')
    this.pets.setActive(id, active)
  }

  setHidden(id: string, hidden: boolean): void {
    this.require(id)
    this.pets.setHidden(id, hidden)
  }

  assignBehavior(petId: string, behavior: Behavior, assignment: BehaviorAssignment | null): void {
    this.require(petId)
    if (assignment?.kind === 'pose') {
      const pose = this.poses.get(assignment.id)
      if (!pose || pose.petId !== petId || pose.status !== 'ready') throw new Error('That photo is not ready yet.')
    }
    if (assignment?.kind === 'animation') {
      const a = this.animations.get(assignment.id)
      if (!a || a.petId !== petId || a.status !== 'ready') throw new Error('That animation is not ready yet.')
      if (!a.approved) throw new Error('Approve this animation before using it.')
    }
    this.behaviors.assign(petId, behavior, assignment)
  }

  /**
   * Make an independent copy of one of the user's pets: profile, behaviour settings, photos, cut-outs and
   * animations, all under new ids, so changing or deleting either pet never affects the other. The copy
   * gets a new name and starts off the desktop; nothing existing is overwritten.
   */
  async duplicate(id: string): Promise<PetRecord> {
    const p = this.require(id)
    if (p.origin === 'builtin') throw new Error("Sample pets can't be copied. Create your own pet instead.")
    const poses = this.poses.listForPet(id)
    const anims = this.animations.listForPet(id)
    if ([...poses, ...anims].some((x) => x.status === 'pending')) throw new Error(`${p.name} is still being prepared. Try again when processing has finished.`)
    const ids = new Map<string, string>()
    for (const x of [...this.media.listForPet(id), ...poses, ...anims]) ids.set(x.id, randomUUID())
    const newId = randomUUID()
    const taken = new Set(this.pets.list().map((x) => x.name.toLowerCase()))
    const base = p.name.slice(0, 50)
    let name = `${base} (copy)`
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (copy ${n})`
    await this.files.copyPet(id, newId, ids)
    try {
      duplicatePetRows(this.db, id, newId, name, ids)
    } catch (err) {
      await this.files.removePet(newId)
      throw err
    }
    return this.require(newId)
  }

  /** Add one of the user's sounds to a pet (copied; the original is never changed). */
  async addSound(petId: string, source: string): Promise<MediaRecord> {
    this.require(petId)
    if (this.media.listForPet(petId).filter((m) => m.kind === 'sound').length >= 30) throw new Error('A pet can have up to 30 sounds.')
    const imported = await this.files.importOriginal(petId, source, ['sound'])
    if (this.media.findBySha(petId, imported.sha256)) {
      await this.files.removeStored(petId, imported.storedFile)
      throw new ImportError('duplicate', `"${imported.originalName}" is already one of this pet's sounds.`)
    }
    return this.media.insert({
      id: imported.mediaId,
      petId,
      kind: 'sound',
      originalName: imported.originalName,
      storedFile: imported.storedFile,
      sha256: imported.sha256,
      bytes: imported.bytes,
      width: null,
      height: null,
      durationMs: null,
    })
  }

  /** Use one of the pet's own sounds for a moment, or none. */
  assignSound(petId: string, event: SoundEvent, mediaId: string | null): void {
    const p = this.require(petId)
    if (mediaId) {
      const m = this.media.get(mediaId)
      if (!m || m.petId !== petId || m.kind !== 'sound') throw new Error("That sound doesn't belong to this pet.")
    }
    const sounds = { ...this.behaviorSettings(p).sounds }
    if (mediaId) sounds[event] = mediaId
    else delete sounds[event]
    this.updateBehavior(petId, { sounds })
  }

  /** A sound was deleted: stop using it. */
  forgetSound(petId: string, mediaId: string): void {
    const p = this.get(petId)
    if (!p) return
    const sounds = Object.fromEntries(Object.entries(this.behaviorSettings(p).sounds).filter(([, id]) => id !== mediaId))
    this.updateBehavior(petId, { sounds })
  }

  /** The asset URL of one of a pet's files. */
  mediaUrl(m: MediaRecord): string {
    return asset(m.petId, ...m.storedFile.split(/[\\/]/))
  }

  /** Remove a pet and the app's copies of its photos and videos (the user's own files elsewhere are untouched). */
  async delete(id: string): Promise<void> {
    const p = this.require(id)
    if (p.origin === 'builtin') throw new Error("Sample pets can't be deleted. You can hide them instead.")
    this.pets.delete(id)
    await this.files.removePet(id)
  }
}
