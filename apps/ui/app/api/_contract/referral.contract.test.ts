import { mobileApi, type ReferralView } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// Refer a friend in the mobile app: the link, the months and the friends, or nothing to refer with.
const view: ReferralView = {
    link: 'https://app.rerun.build/i/clement',
    host: 'app.rerun.build/i/',
    code: 'clement',
    monthsEarned: 2,
    cap: 12,
    milestones: [1, 3, 6, 12],
    friends: [{ id: 'ref-1', name: 'Ada', email: 'ada@example.com', status: 'subscribed' }],
    moreFriends: 0,
}

const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, view: null as ReferralView | null }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@rerun/cloud/billing.server', () => ({ referralViewFor: async () => state.view }))

describe('Refer a friend in the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = fakeSupabase(tableResolver({}))
        state.ctx = contractContext(state.db)
        state.view = view
    })

    it('reads the link and the friends it brought', async () => {
        const { GET } = await import('@/app/api/v1/referral/route')
        expect(await expectContract(mobileApi.getReferral, await callRoute(GET, mobileApi.getReferral))).toEqual(view)
    })

    it('answers 404 where the workspace cannot refer', async () => {
        const { GET } = await import('@/app/api/v1/referral/route')
        state.view = null
        await expectContract(mobileApi.getReferral, await callRoute(GET, mobileApi.getReferral), 404)
    })
})
