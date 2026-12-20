import { z } from 'zod'
import { PET_OPACITY_MAX, PET_OPACITY_MIN, PET_SCALE_MAX, PET_SCALE_MIN } from './limits'

export { IPC } from './ipc-channels'

export const PetIdSchema = z.uuid()

export const PlacementUpdateSchema = z
  .object({
    petId: PetIdSchema,
    scale: z.number().min(PET_SCALE_MIN).max(PET_SCALE_MAX).optional(),
    opacity: z.number().min(PET_OPACITY_MIN).max(PET_OPACITY_MAX).optional(),
    displayKey: z.string().min(1).max(200).optional(),
  })
  .strict()

export const BooleanSchema = z.boolean()
export const WheelDirectionSchema = z.union([z.literal(1), z.literal(-1)])

export { IPC_ACTIVITIES, IPC_BACKUP, IPC_COMPANION, IPC_GENERATION, IPC_HISTORY, IPC_PETS, IPC_SPEECH, IPC_SUPPORT, IPC_WALLPAPER } from './ipc-channels'

export const UuidSchema = z.uuid()
export const PathListSchema = z.array(z.string().min(1).max(4096)).min(1).max(200)
export const FilePickKindSchema = z.enum(['photos', 'videos', 'media', 'animation', 'frames', 'spritesheet', 'sound', 'wallpaper', 'package', 'backup'])
export type FilePickKind = z.infer<typeof FilePickKindSchema>

export const PoseEditSchema = z
  .object({
    softness: z.number().min(0).max(20).optional(),
    edgeShift: z.number().min(-20).max(20).optional(),
    keep: z.array(z.number().int().min(0).max(16)).max(8).nullable().optional(),
  })
  .strict()

export const CropRectSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .strict()
  .refine((c) => c.x + c.width <= 1.0001 && c.y + c.height <= 1.0001, 'Crop outside the photo')

export const MaskBytesSchema = z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength <= 40 * 1024 * 1024)
