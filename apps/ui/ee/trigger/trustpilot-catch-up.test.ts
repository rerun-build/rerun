import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pickLifecycleEmail, type LifecycleCandidate, type LifecycleSnapshot } from '@/ee/lib/lifecycle/decide'
import { loadLifecycleContext, type LifecycleContext, type UserRow } from '@/ee/lib/lifecycle/discovery'
import { findTrustpilotBacklog } from '@/ee/lib/lifecycle/discovery-customers'
import { deliverLifecycleEmail, lifecycleSkipReason } from '@/ee/lib/lifecycle/send'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase } from '@/test/supabase-fake'
import { runContext } from '@/test/trigger-sdk'
import { trustpilotCatchUp } from './trustpilot-catch-up'

vi.mock('@trigger.dev/sdk/v3', async () => (await import('@/test/trigger-sdk')).triggerSdkMock())
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/ee/lib/lifecycle/decide', () => ({ pickLifecycleEmail: vi.fn() }))
vi.mock('@/ee/lib/lifecycle/discovery', () => ({ loadLifecycleContext: vi.fn() }))
vi.mock('@/ee/lib/lifecycle/discovery-customers', () => ({ findTrustpilotBacklog: vi.fn() }))
vi.mock('@/ee/lib/lifecycle/send', () => ({ deliverLifecycleEmail: vi.fn(), lifecycleSkipReason: vi.fn() }))

function customers(workspaceIds: number[]): LifecycleContext {
    const snapshots = workspaceIds.map(id => ({ userId: `u${id}`, workspaceId: id }) as LifecycleSnapshot)
    return { snapshots, users: new Map(snapshots.map(({ userId, workspaceId }) => [userId, { id: userId, workspace_id: workspaceId } as UserRow])), workspaces: new Map(), agentNames: new Map() }
}

type Run = (payload: unknown, params: unknown) => Promise<unknown>
const run = (payload: unknown, env: Parameters<typeof runContext>[0] = 'PRODUCTION') => (trustpilotCatchUp as unknown as { run: Run }).run(payload, runContext(env))

describe('trustpilotCatchUp', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubEnv('EMAIL_REDIRECT_TO', '')
        withServiceRole(fakeSupabase())
        vi.mocked(findTrustpilotBacklog).mockResolvedValue(new Set([1, 2, 3]))
        // 9 was found by the sweep's own queries: inside its window, the sweep asks it.
        vi.mocked(loadLifecycleContext).mockResolvedValue(customers([9, 1, 2, 3]))
        vi.mocked(pickLifecycleEmail).mockImplementation(snapshot => ({ sequenceKey: 'trustpilot_invite', userId: snapshot.userId, workspaceId: snapshot.workspaceId, agentId: null, agentName: null, category: 'product', urgent: false }) satisfies LifecycleCandidate)
        vi.mocked(deliverLifecycleEmail).mockResolvedValue({ sent: true })
        vi.mocked(lifecycleSkipReason).mockResolvedValue(null)
    })
    afterEach(() => vi.unstubAllEnvs())

    it('counts who would be asked on a dry run, and sends nothing', async () => {
        vi.mocked(lifecycleSkipReason).mockResolvedValueOnce('a coworker broke this week')

        await expect(run({ dryRun: true, perDay: 1, days: 5 })).resolves.toEqual({ considered: 3, picked: 3, asked: 2, skipped: { 'a coworker broke this week': 1 }, nextWave: false })
        expect(deliverLifecycleEmail).not.toHaveBeenCalled()
        expect(trustpilotCatchUp.trigger).not.toHaveBeenCalled()
    })

    it('looks past the window of the invitation, and at nothing else', async () => {
        await run({ dryRun: true })

        expect(pickLifecycleEmail).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 1 }), expect.any(Date), { ladder: ['trustpilot_invite'], late: true })
        expect(pickLifecycleEmail).not.toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 9 }), expect.anything(), expect.anything())
    })

    it('stops at the number of the day, then starts again a day later with a day less', async () => {
        vi.mocked(deliverLifecycleEmail).mockResolvedValueOnce({ sent: false, reason: 'no routine worked lately' })

        await expect(run({ perDay: 1, days: 3 })).resolves.toMatchObject({ asked: 1, skipped: { 'no routine worked lately': 1 }, nextWave: true })
        expect(deliverLifecycleEmail).toHaveBeenCalledTimes(2)
        expect(trustpilotCatchUp.trigger).toHaveBeenCalledExactlyOnceWith({ perDay: 1, days: 2 }, { delay: '24h' })
    })

    it('comes back the next day for who was missed, even once everybody was tried', async () => {
        vi.mocked(deliverLifecycleEmail).mockResolvedValueOnce({ sent: false, reason: 'rate_limit: slow down' })

        await expect(run({ perDay: 20, days: 2 })).resolves.toMatchObject({ picked: 3, asked: 2, skipped: { 'rate_limit: slow down': 1 }, nextWave: true })
        expect(trustpilotCatchUp.trigger).toHaveBeenCalledExactlyOnceWith({ perDay: 20, days: 1 }, { delay: '24h' })
    })

    it('ends on the last day', async () => {
        await expect(run({ perDay: 1, days: 1 })).resolves.toMatchObject({ asked: 1, nextWave: false })
        expect(trustpilotCatchUp.trigger).not.toHaveBeenCalled()
    })

    it('goes on with the others when one delivery throws', async () => {
        vi.mocked(deliverLifecycleEmail).mockRejectedValueOnce(new Error('auth admin down'))

        await expect(run({ perDay: 5, days: 1 })).resolves.toMatchObject({ asked: 2, skipped: { 'auth admin down': 1 } })
    })

    it.each([{}, { perDay: 20 }, { perDay: 0, days: 3 }, { perDay: 20, days: 1.5 }])('refuses to send without an approved number: %o', async payload => {
        await expect(run(payload)).rejects.toThrow(/approved/)
        expect(deliverLifecycleEmail).not.toHaveBeenCalled()
    })

    it('only counts in development, even with the emails redirected', async () => {
        vi.stubEnv('EMAIL_REDIRECT_TO', 'inbox@mail.test')

        await expect(run({ perDay: 20, days: 1 }, 'DEVELOPMENT')).rejects.toThrow(/development/)
        expect(deliverLifecycleEmail).not.toHaveBeenCalled()
        await expect(run({ dryRun: true }, 'DEVELOPMENT')).resolves.toMatchObject({ asked: 3 })
    })

    it('refuses to email the people of a clone of production', async () => {
        await expect(run({ perDay: 20, days: 1 }, 'STAGING')).rejects.toThrow(/EMAIL_REDIRECT_TO/)
        expect(deliverLifecycleEmail).not.toHaveBeenCalled()
    })
})
