import { mobileApi, type CoworkerShareView } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// A coworker's share sheet in the mobile app: its cards, a card as a picture, its public page.
const SCOUT = '8d4e2a1f-3b6c-4d7e-9a8b-1c2d3e4f5a6b'
const STRANGER = 'e1d2c3b4-a5f6-4e7d-8c9b-0a1b2c3d4e5f'
const LINK = 'https://app.rerun.build/c/k7f3q2'
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, shared: false, empty: false, drawn: [] as unknown[] }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/app/api/_services/coworker-share.service', async importOriginal => {
    const actual = await importOriginal<typeof import('@/app/api/_services/coworker-share.service')>()
    const { AuthorizationError } = await import('@/app/api/_auth/errors')
    const reach = (agentId: string) => {
        if (agentId !== SCOUT) throw new AuthorizationError('coworkerNotFound')
        if (state.empty) throw new actual.CoworkerShareUnavailableError()
    }
    return {
        ...actual,
        readCoworkerShare: async (_ctx: unknown, agentId: string): Promise<CoworkerShareView> => {
            reach(agentId)
            return { name: 'Scout', link: LINK, shared: state.shared, cards: ['portrait', 'work', 'apps', 'hour', 'invite'] }
        },
        prepareCoworkerShareCard: async (_ctx: unknown, agentId: string) => reach(agentId),
        shareCoworker: async (_ctx: unknown, agentId: string) => {
            reach(agentId)
            state.shared = true
            return LINK
        },
        unshareCoworker: async (_ctx: unknown, agentId: string) => {
            reach(agentId)
            state.shared = false
        },
    }
})
vi.mock('@/lib/coworker-share/card', () => ({
    coworkerCardResponse: async (_req: Request, card: unknown) => {
        state.drawn.push(card)
        return new Response(png, { headers: { 'Content-Type': 'image/png' } })
    },
}))

describe('sharing a coworker from the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = fakeSupabase(tableResolver({}))
        state.ctx = contractContext(state.db)
        state.shared = false
        state.empty = false
        state.drawn = []
    })

    it('reads the cards and the address, not public yet', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/share/route')
        expect(await expectContract(mobileApi.getCoworkerShare, await callRoute(GET, mobileApi.getCoworkerShare, { params: { id: SCOUT } }))).toEqual({ name: 'Scout', link: LINK, shared: false, cards: ['portrait', 'work', 'apps', 'hour', 'invite'] })
        await expectContract(mobileApi.getCoworkerShare, await callRoute(GET, mobileApi.getCoworkerShare, { params: { id: STRANGER } }), 404)
        state.empty = true
        await expectContract(mobileApi.getCoworkerShare, await callRoute(GET, mobileApi.getCoworkerShare, { params: { id: SCOUT } }), 404)
    })

    it('hands a card over as a picture, drawn in the language of the account', async () => {
        state.ctx = contractContext(state.db!, { userLocale: 'fr' })
        const { GET } = await import('@/app/api/v1/agents/[id]/share/card/route')
        expect(await expectContract(mobileApi.getCoworkerShareCard, await callRoute(GET, mobileApi.getCoworkerShareCard, { params: { id: SCOUT }, query: { card: 'work', format: 'square' } }))).toEqual(png)
        expect(state.drawn).toEqual([expect.objectContaining({ agentId: SCOUT, card: 'work', format: 'square', locale: 'fr' })])
        await expectContract(mobileApi.getCoworkerShareCard, await callRoute(GET, mobileApi.getCoworkerShareCard, { params: { id: STRANGER }, query: { card: 'work', format: 'story' } }), 404)
    })

    // Android downloads the card with only the headers the app gives, and an account that follows the
    // phone has no language of its own.
    it('draws the card in the language the app names when the account picked none', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/share/card/route')
        await expectContract(mobileApi.getCoworkerShareCard, await callRoute(GET, mobileApi.getCoworkerShareCard, { params: { id: SCOUT }, query: { card: 'work', format: 'story' }, client: 'android/1.0.2 (38)', headers: { 'accept-language': 'fr' } }))
        expect(state.drawn).toEqual([expect.objectContaining({ agentId: SCOUT, locale: 'fr' })])
    })

    it('makes the page public, then takes it down', async () => {
        const { POST, DELETE } = await import('@/app/api/v1/agents/[id]/share/route')
        expect(await expectContract(mobileApi.shareCoworker, await callRoute(POST, mobileApi.shareCoworker, { params: { id: SCOUT } }))).toEqual({ link: LINK })
        expect(state.shared).toBe(true)
        expect(await expectContract(mobileApi.unshareCoworker, await callRoute(DELETE, mobileApi.unshareCoworker, { params: { id: SCOUT } }))).toBeUndefined()
        expect(state.shared).toBe(false)
        await expectContract(mobileApi.unshareCoworker, await callRoute(DELETE, mobileApi.unshareCoworker, { params: { id: STRANGER } }), 404)
    })
})
