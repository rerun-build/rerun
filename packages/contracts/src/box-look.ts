import { z } from 'zod'
import { coworkerStickerSchema } from './coworker-look.js'

export const BOX_SIGN_SPOTS = ['top', 'right', 'bottom', 'left', 'center'] as const
export type BoxSignSpot = (typeof BOX_SIGN_SPOTS)[number]

export const boxLookSchema = z.object({
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .toLowerCase()
        .optional(),
    sign: coworkerStickerSchema.optional(),
    signAt: z.enum(BOX_SIGN_SPOTS).optional(),
})
export type BoxLook = z.infer<typeof boxLookSchema>

export function parseBoxLook(value: unknown): BoxLook | null {
    const parsed = boxLookSchema.safeParse(value)
    return parsed.success ? parsed.data : null
}
