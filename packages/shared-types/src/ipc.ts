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
