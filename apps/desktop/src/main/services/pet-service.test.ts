import Database from 'better-sqlite3'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configureConnection, migrate } from '@mypet/database'
import { DEFAULT_PROFILE } from '@mypet/shared-types'
import { PetFiles } from './pet-files'
import { PetService } from './pet-service'

let dir: string
let db: Database.Database
let svc: PetService

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mypet-pets-'))
  db = new Database(join(dir, 'db.sqlite'))
  configureConnection(db)
  migrate(db)
  svc = new PetService(db, [], new PetFiles(join(dir, 'pets')))
})
afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

/** A pet with one photo, a ready cut-out, a ready video animation and behaviour assignments, with files on disk. */
function makePet(name = 'Chelsea') {
  const pet = svc.create({ ...DEFAULT_PROFILE, name })
  const mediaId = 'media-0000-aaaa'
  const poseId = 'pose-0000-bbbb'
  const animId = 'anim-0000-cccc'
  const files = svc.files
  mkdirSync(files.originalsDir(pet.id), { recursive: true })
  writeFileSync(join(files.originalsDir(pet.id), `${mediaId}.jpg`), 'original photo')
  mkdirSync(files.poseDir(pet.id, poseId), { recursive: true })
  writeFileSync(join(files.poseDir(pet.id, poseId), 'cutout.png'), 'cut-out')
  mkdirSync(files.animationDir(pet.id, animId), { recursive: true })
  writeFileSync(join(files.animationDir(pet.id, animId), 'frame-0001.png'), 'frame')
  mkdirSync(join(files.petDir(pet.id), 'tmp', 'junk'), { recursive: true })
  writeFileSync(join(files.petDir(pet.id), 'tmp', 'junk', 'x'), 'temporary')
  svc.media.insert({ id: mediaId, petId: pet.id, kind: 'photo', originalName: 'me.jpg', storedFile: `originals/${mediaId}.jpg`, sha256: 'ab', bytes: 14, width: 10, height: 10, durationMs: null })
  svc.poses.insert({ id: poseId, petId: pet.id, mediaId })
  svc.poses.update(poseId, { status: 'ready', cutoutW: 10, cutoutH: 10 })
  svc.animations.insert({ id: animId, petId: pet.id, mediaId, name: 'Walk', source: 'video', paramsJson: JSON.stringify({ mediaId }) })
  svc.animations.update(animId, { status: 'ready', frameCount: 1 })
  svc.pets.update(pet.id, { mainPoseId: poseId, profilePoseId: poseId })
  svc.assignBehavior(pet.id, 'sit', { kind: 'pose', id: poseId })
  svc.assignBehavior(pet.id, 'walk', { kind: 'animation', id: animId })
  svc.updateBehavior(pet.id, { favorites: ['play'] })
  svc.pets.setActive(pet.id, true)
  return { pet, mediaId, poseId, animId }
}

describe('PetService.duplicate', () => {
  it('copies the profile, files and artwork under new ids, so the two pets are independent', async () => {
    const { pet, mediaId, poseId, animId } = makePet()
    const copy = await svc.duplicate(pet.id)
    expect(copy.id).not.toBe(pet.id)
    expect(copy.name).toBe('Chelsea (copy)')
    expect(svc.behaviorSettings(copy).favorites).toEqual(['play'])

    const d = svc.detail(copy.id)
    expect(d.media).toHaveLength(1)
    expect(d.poses).toHaveLength(1)
    expect(d.animations).toHaveLength(1)
    const [m, p, a] = [d.media[0]!, d.poses[0]!, d.animations[0]!]
    for (const id of [m.id, p.id, a.id]) expect([mediaId, poseId, animId]).not.toContain(id)
    expect(svc.poses.get(p.id)?.mediaId).toBe(m.id)
    expect(svc.animations.get(a.id)).toMatchObject({ mediaId: m.id, status: 'ready', paramsJson: JSON.stringify({ mediaId: m.id }) })
    expect(svc.pets.get(copy.id)).toMatchObject({ mainPoseId: p.id, profilePoseId: p.id })
    expect(svc.behaviors.listForPet(copy.id).map((b) => b.assetId).sort()).toEqual([a.id, p.id].sort())
    // Starts off the desktop.
    expect(svc.activeVisuals().map((v) => v.pet.id)).toEqual([pet.id])

    // The copy has its own files; temporary files are not copied.
    const files = svc.files
    expect(readFileSync(svc.files.storedPath(copy.id, `originals/${m.id}.jpg`), 'utf8')).toBe('original photo')
    expect(existsSync(join(files.poseDir(copy.id, p.id), 'cutout.png'))).toBe(true)
    expect(existsSync(join(files.animationDir(copy.id, a.id), 'frame-0001.png'))).toBe(true)
    expect(existsSync(join(files.petDir(copy.id), 'tmp'))).toBe(false)

    // Deleting the original leaves the copy whole.
    await svc.delete(pet.id)
    expect(existsSync(join(files.poseDir(copy.id, p.id), 'cutout.png'))).toBe(true)
    expect(svc.detail(copy.id).animations[0]?.status).toBe('ready')
  })

  it('never reuses a name and refuses samples and pets still being prepared', async () => {
    const { pet } = makePet('Rex')
    expect((await svc.duplicate(pet.id)).name).toBe('Rex (copy)')
    expect((await svc.duplicate(pet.id)).name).toBe('Rex (copy 2)')
    svc.poses.insert({ id: 'pending-pose', petId: pet.id, mediaId: null })
    await expect(svc.duplicate(pet.id)).rejects.toThrow('still being prepared')
    expect(svc.list()).toHaveLength(3)
  })
})
