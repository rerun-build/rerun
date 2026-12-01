import { coworkerLookSchema } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

describe('the sticker style and the hidden name in a look', () => {
    const look = { eyes: 'round', mouth: 'smile', color: '#0f52ff', sticker: { kind: 'emoji', emoji: '🦊' } } as const

    it('takes a flat or standing sticker and a hidden name', () => {
        expect(coworkerLookSchema.parse({ ...look, stickerStyle: 'standing', hideName: true })).toMatchObject({ stickerStyle: 'standing', hideName: true })
        expect(coworkerLookSchema.safeParse({ ...look, stickerStyle: 'flat', hideName: false }).success).toBe(true)
    })

    it('keeps a look without them valid', () => {
        expect(coworkerLookSchema.safeParse(look).success).toBe(true)
    })

    it('refuses any other style', () => {
        expect(coworkerLookSchema.safeParse({ ...look, stickerStyle: 'floating' }).success).toBe(false)
        expect(coworkerLookSchema.safeParse({ ...look, hideName: 'yes' }).success).toBe(false)
    })
})
