import { coworkerLookSchema } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { firstEmoji, fitInSquare } from './sticker'

describe('fitInSquare', () => {
    it('keeps a square image at full size', () => {
        expect(fitInSquare(512, 512)).toEqual({ x: 0, y: 0, width: 64, height: 64 })
    })

    it('centres a wide image vertically', () => {
        expect(fitInSquare(200, 100)).toEqual({ x: 0, y: 16, width: 64, height: 32 })
    })

    it('centres a tall image horizontally', () => {
        expect(fitInSquare(50, 100)).toEqual({ x: 16, y: 0, width: 32, height: 64 })
    })
})

describe('firstEmoji', () => {
    it('keeps the first emoji, joined sequences included', () => {
        expect(firstEmoji(' 👩‍💻 and more')).toBe('👩‍💻')
    })

    it('refuses text that does not start with an emoji', () => {
        expect(firstEmoji('ab')).toBeNull()
        expect(firstEmoji('   ')).toBeNull()
    })
})

describe('the sticker in a look', () => {
    const look = { eyes: 'round', mouth: 'smile', color: '#0f52ff' } as const

    it('takes an emoji and a small PNG', () => {
        expect(coworkerLookSchema.safeParse({ ...look, sticker: { kind: 'emoji', emoji: '🦊' } }).success).toBe(true)
        expect(coworkerLookSchema.safeParse({ ...look, sticker: { kind: 'image', src: 'data:image/png;base64,iVBORw0KGgo=' } }).success).toBe(true)
    })

    it('refuses text, other image types and pictures past the limit', () => {
        expect(coworkerLookSchema.safeParse({ ...look, sticker: { kind: 'emoji', emoji: 'hi' } }).success).toBe(false)
        expect(coworkerLookSchema.safeParse({ ...look, sticker: { kind: 'image', src: 'data:image/svg+xml;base64,PHN2Zz4=' } }).success).toBe(false)
        expect(coworkerLookSchema.safeParse({ ...look, sticker: { kind: 'image', src: `data:image/png;base64,${'A'.repeat(30000)}` } }).success).toBe(false)
    })

    it('keeps a look without a sticker valid', () => {
        expect(coworkerLookSchema.safeParse(look).success).toBe(true)
    })
})
