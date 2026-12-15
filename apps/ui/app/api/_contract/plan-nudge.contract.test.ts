import { mobileApi, PLAN_NUDGE_GAP_DAYS, PLAN_NUDGE_MAX_SHOWS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { ForemanAnswers } from '@/lib/foreman/phase'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The pop-in that offers to connect an AI plan, as the phone counts its shows with the web.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, answers: {} as ForemanAnswers }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => {
    const actual = await importOriginal<typeof import('@/app/api/_auth/ownership')>()
    return {
        ...actual,
        requireWorkspaceContext: async () => state.ctx,
        requireAdminContext: async () => {
            if (state.ctx?.role !== 'admin') throw new actual.AuthorizationError(actual.ADMIN_ONLY)
            return state.ctx
        },
    }
})
vi.mock('@/lib/foreman/profile', () => ({
    readAnswers: async () => state.answers,
    writeAnswers: async (_ctx: unknown, answers: ForemanAnswers) => {
        state.answers = answers
    },
}))

describe('the plan pop-in of the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = fakeSupabase(tableResolver({}))
        state.ctx = contractContext(state.db)
        state.answers = { foreman: { subscriptionOffer: { declined: ['first_coworker'] } } }
    })

    it('reads no show yet, keeps one, and refuses another device the same day', async () => {
        const { GET, POST } = await import('@/app/api/v1/plan-nudge/route')
        expect(await expectContract(mobileApi.getPlanNudge, await callRoute(GET, mobileApi.getPlanNudge))).toEqual({ shownAt: [] })

        const first = (await expectContract(mobileApi.recordPlanNudgeShown, await callRoute(POST, mobileApi.recordPlanNudgeShown))) as { shownAt: string[]; recorded: boolean }
        expect(first.recorded).toBe(true)
        expect(first.shownAt).toHaveLength(1)
        expect(state.answers.foreman?.subscriptionOffer?.declined).toEqual(['first_coworker'])
        expect(await expectContract(mobileApi.getPlanNudge, await callRoute(GET, mobileApi.getPlanNudge))).toEqual({ shownAt: first.shownAt })

        const second = await expectContract(mobileApi.recordPlanNudgeShown, await callRoute(POST, mobileApi.recordPlanNudgeShown))
        expect(second).toEqual({ shownAt: first.shownAt, recorded: false })
    })

    it('keeps the return once the gap has passed, and nothing past the last show', async () => {
        const { POST } = await import('@/app/api/v1/plan-nudge/route')
        state.answers = { foreman: { subscriptionOffer: { nudgeShownAt: [new Date(Date.now() - (PLAN_NUDGE_GAP_DAYS + 1) * 86_400_000).toISOString()] } } }
        expect(await expectContract(mobileApi.recordPlanNudgeShown, await callRoute(POST, mobileApi.recordPlanNudgeShown))).toMatchObject({ recorded: true })
        expect(state.answers.foreman?.subscriptionOffer?.nudgeShownAt).toHaveLength(PLAN_NUDGE_MAX_SHOWS)
        expect(await expectContract(mobileApi.recordPlanNudgeShown, await callRoute(POST, mobileApi.recordPlanNudgeShown))).toMatchObject({ recorded: false })
    })

    it('keeps a show only for an admin', async () => {
        state.ctx = contractContext(state.db!, { role: 'member' })
        const { POST } = await import('@/app/api/v1/plan-nudge/route')
        await expectContract(mobileApi.recordPlanNudgeShown, await callRoute(POST, mobileApi.recordPlanNudgeShown), 403)
        expect(state.answers.foreman?.subscriptionOffer?.nudgeShownAt).toBeUndefined()
    })
})
