import { mobileApi, type MachineSaturationView } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { CONTRACT_WORKSPACE, callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The reminder of the mobile Home: how long the machine was saturated over the last 24 hours, read as the app reads it.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, samples: null as unknown }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: async () => state.ctx,
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@rerun/cloud/engines', () => ({ readMachineSaturation: async () => state.samples }))

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

describe('the machine saturation reminder of the mobile app', () => {
    beforeEach(() => {
        state.db = fakeSupabase(
            tableResolver({
                notifications: [
                    { workspace_id: CONTRACT_WORKSPACE.id, kind: 'error', event: 'agent.schedule.completed', created_at: minutesAgo(100) },
                    { workspace_id: CONTRACT_WORKSPACE.id, kind: 'success', event: 'agent.message.completed', created_at: minutesAgo(100) },
                ],
            }),
        )
        state.ctx = contractContext(state.db)
        state.samples = null
    })

    it('says nothing on a machine no host samples', async () => {
        const { GET } = await import('@/app/api/v1/machine/saturation/route')
        expect(await expectContract(mobileApi.getMachineSaturation, await callRoute(GET, mobileApi.getMachineSaturation))).toEqual({ recap: null })
    })

    it('tells how long the machine was saturated and the runs that failed meanwhile', async () => {
        state.samples = { size: 'small', saturatedAt: Array.from({ length: 30 }, (_, index) => minutesAgo(120 - index)) }
        const { GET } = await import('@/app/api/v1/machine/saturation/route')
        const view = (await expectContract(mobileApi.getMachineSaturation, await callRoute(GET, mobileApi.getMachineSaturation))) as MachineSaturationView
        expect(view.recap?.hours.reduce((sum, minutes) => sum + minutes, 0)).toBe(30)
        expect(view.recap).toMatchObject({ failedTasks: 1, size: 'small' })
    })

    it('says nothing of a machine that was powered off', async () => {
        state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, boxes_archived_at: '2026-11-29T08:00:00.000Z' } })
        state.samples = { size: 'small', saturatedAt: Array.from({ length: 30 }, (_, index) => minutesAgo(120 - index)) }
        const { GET } = await import('@/app/api/v1/machine/saturation/route')
        expect(await expectContract(mobileApi.getMachineSaturation, await callRoute(GET, mobileApi.getMachineSaturation))).toEqual({ recap: null })
    })
})
