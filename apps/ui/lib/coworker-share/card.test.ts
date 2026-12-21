import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const { readSignedCoworkerCard, signedCoworkerCardQuery } = await import('./card')

beforeAll(() => {
    process.env.BOARD_IMAGE_SECRET = 'test-secret'
})

const card = { workspaceId: 7, agentId: 'agent-1', userId: 'user-1', card: 'work', format: 'square', locale: 'fr' } as const

describe('the signed query of a coworker card', () => {
    it('opens the card it was signed for, for five minutes', () => {
        const query = new URLSearchParams(signedCoworkerCardQuery(card, 1_000))
        expect(readSignedCoworkerCard(query, 2_000)).toEqual(card)
        expect(readSignedCoworkerCard(query, 1_000 + 5 * 60_000 + 1)).toBeNull()
    })

    it('refuses a query changed after it was signed', () => {
        const query = new URLSearchParams(signedCoworkerCardQuery(card, 1_000))
        query.set('a', 'agent-2')
        expect(readSignedCoworkerCard(query, 2_000)).toBeNull()
    })

    it('draws the card in the language of whoever asked, not the screenshot service', () => {
        const query = new URLSearchParams(signedCoworkerCardQuery(card, 1_000))
        query.set('l', 'en')
        expect(readSignedCoworkerCard(query, 2_000)).toBeNull()
        const unsure = new URLSearchParams(signedCoworkerCardQuery({ ...card, locale: null }, 1_000))
        expect(readSignedCoworkerCard(unsure, 2_000)).toEqual({ ...card, locale: null })
    })
})
