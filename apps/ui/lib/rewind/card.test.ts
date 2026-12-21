import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const { readSignedRewindCard, signedRewindCardQuery } = await import('./card')

beforeAll(() => {
    process.env.BOARD_IMAGE_SECRET = 'test-secret'
})

const card = { workspaceId: 42, format: 'story', locale: 'fr' } as const

describe('the signed query of a Rewind card', () => {
    it('opens the card it was signed for, until it expires', () => {
        const query = new URLSearchParams(signedRewindCardQuery(card, 1_000))
        expect(readSignedRewindCard(query, 2_000)).toEqual(card)
        expect(readSignedRewindCard(query, 1_000 + 6 * 60_000)).toBeNull()
    })

    it('refuses another workspace or format than the one signed', () => {
        const query = new URLSearchParams(signedRewindCardQuery(card, 1_000))
        query.set('w', '43')
        expect(readSignedRewindCard(query, 2_000)).toBeNull()
        const og = new URLSearchParams(signedRewindCardQuery(card, 1_000))
        og.set('format', 'og')
        expect(readSignedRewindCard(og, 2_000)).toBeNull()
    })

    it('draws the card in the language of whoever asked, not the screenshot service', () => {
        const query = new URLSearchParams(signedRewindCardQuery(card, 1_000))
        query.set('l', 'en')
        expect(readSignedRewindCard(query, 2_000)).toBeNull()
        const unsure = new URLSearchParams(signedRewindCardQuery({ ...card, locale: null }, 1_000))
        expect(readSignedRewindCard(unsure, 2_000)).toEqual({ ...card, locale: null })
    })
})
