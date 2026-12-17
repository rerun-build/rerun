import { captureServer } from '@rerun/analytics/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { GettingStartedItem } from '@/lib/onboarding/getting-started'
import { fakeSupabase, writeMethodOf, type FakeSupabase, type SupabaseResult } from '@/test/supabase-fake'
import { resolveWorkspaceOwner } from './workspace-owner.service'
import { extendTrial } from '@rerun/cloud/billing.server'
import { catchUpEngineSteps, grantGettingStartedRewards, markGettingStarted, markWorkToolConnected, reportGettingStartedSteps, skipGettingStartedStep } from './getting-started.service'
import { findWorkspaceEngine } from './workspace-engine.service'
import { supportsVault } from '@/lib/engine/client'
import { listVaultItems } from '@/lib/engine/vault-client'
import { withServiceRole } from '@/test/service-role'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/client', () => ({ listConnections: vi.fn(), listSchedules: vi.fn(), supportsVault: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ listVaultItems: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ authenticateEngineToken: vi.fn(), findWorkspaceEngine: vi.fn() }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))
vi.mock('@rerun/cloud/billing.server', () => ({ extendTrial: vi.fn(), subscriptionHasCard: vi.fn() }))
vi.mock('./workspace-owner.service', () => ({ resolveWorkspaceOwner: vi.fn() }))
vi.mock('@rerun/analytics/server', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/analytics/server')>()), captureServer: vi.fn() }))

const WORKSPACE_ID = 42

let workspace: { subscription_status: string | null; stripe_subscription_id: string | null; trial_started_at?: string | null; trial_ends_at?: string | null } | null
let claim: SupabaseResult
let unreported: { item: string; done_at: string }[]
let skipped: SupabaseResult
let invitations: number
let db: FakeSupabase

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    workspace = { subscription_status: 'trialing', stripe_subscription_id: 'sub_1', trial_started_at: '2026-12-01T00:00:00Z', trial_ends_at: '2026-12-06T00:00:00Z' }
    claim = { error: null }
    unreported = []
    skipped = { data: [{ item: 'invite' }], error: null }
    invitations = 1
    db = fakeSupabase((table, calls) => {
        if (table === 'workspaces') return { data: workspace }
        if (table === 'workspace_invitations') return { count: invitations }
        if (table === 'workspace_members') return { count: 1 }
        if (table === 'workspace_getting_started' && writeMethodOf(calls) === 'insert') return claim
        if (table === 'workspace_getting_started' && writeMethodOf(calls) === 'update') return { data: unreported.splice(0) }
        if (table === 'workspace_getting_started' && writeMethodOf(calls) === 'upsert') return skipped
        return undefined
    })
    vi.mocked(extendTrial).mockResolvedValue(true as never)
    vi.mocked(resolveWorkspaceOwner).mockResolvedValue({ userId: 'user_1', email: 'owner@rerun.test' })
})

function rewardWrites() {
    return db.writes('workspace_getting_started')
}

describe('grantGettingStartedRewards', () => {
    it('adds a day for each action done, each under its own key, and says so', async () => {
        const rewards = await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider', 'invite']))

        expect(rewardWrites().filter(write => write.method === 'insert').map(write => write.payload)).toEqual([
            { workspace_id: WORKSPACE_ID, item: 'reward_ai_provider' },
            { workspace_id: WORKSPACE_ID, item: 'reward_invite' },
        ])
        expect(vi.mocked(extendTrial).mock.calls).toEqual([
            [WORKSPACE_ID, 'sub_1', 1, 'getting-started-ws-42-ai'],
            [WORKSPACE_ID, 'sub_1', 1, 'getting-started-ws-42-invite'],
        ])
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'trial_extended', { days: 1, source: 'getting_started', step: 'invite' }, expect.objectContaining({ uuid: expect.any(String) }))
        expect(rewards).toEqual({ ai_provider: 'granted', work_tool: 'available', invite: 'granted' })
    })

    it('adds no day for an invitation step passed with Skip, with nobody invited behind it', async () => {
        invitations = 0
        const rewards = await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider', 'invite']))

        expect(rewardWrites().filter(write => write.method === 'insert').map(write => write.payload)).toEqual([{ workspace_id: WORKSPACE_ID, item: 'reward_ai_provider' }])
        expect(rewards.invite).not.toBe('granted')
    })

    it('adds nothing for a day already added, nor to a workspace that won the former three days', async () => {
        await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider', 'reward_ai_provider']))
        await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider', 'reward']))
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('stops at the ceiling every extension shares', async () => {
        workspace = { ...workspace!, trial_started_at: '2026-12-01T00:00:00Z', trial_ends_at: '2026-12-10T00:00:00Z' }
        const rewards = await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider', 'work_tool', 'invite']))
        expect(extendTrial).toHaveBeenCalledTimes(1)
        expect(rewards).toEqual({ ai_provider: 'granted', work_tool: null, invite: null })
    })

    it.each([
        ['a paid workspace', { subscription_status: 'active', stripe_subscription_id: 'sub_1' }],
        ['a trial without a Stripe subscription', { subscription_status: 'trialing', stripe_subscription_id: null }],
    ])('claims nothing for %s', async (_label, row) => {
        workspace = { ...workspace!, ...row }
        await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider']))
        expect(rewardWrites()).toEqual([])
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('extends nothing when another tab already holds the claim', async () => {
        claim = { error: { code: '23505', message: 'duplicate key' } }
        await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider']))
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('releases the claim when Stripe declines to extend', async () => {
        vi.mocked(extendTrial).mockResolvedValue(false as never)

        const rewards = await grantGettingStartedRewards(db.client, WORKSPACE_ID, new Set<GettingStartedItem>(['ai_provider']))

        const release = rewardWrites().find(write => write.method === 'delete')
        expect(release?.filters.map(call => call.args)).toEqual([
            ['workspace_id', WORKSPACE_ID],
            ['item', 'reward_ai_provider'],
        ])
        expect(rewards.ai_provider).toBe('available')
    })
})

describe('reportGettingStartedSteps', () => {
    it('reports a step a trigger ticked, dated from when it was done', async () => {
        unreported = [{ item: 'first_agent', done_at: '2026-10-08T09:00:00.000Z' }]
        await reportGettingStartedSteps(db.client, WORKSPACE_ID)

        expect(captureServer).toHaveBeenCalledTimes(1)
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'getting_started_step_completed', { step: 'first_agent' }, { uuid: expect.any(String), timestamp: new Date('2026-10-08T09:00:00.000Z'), workspaceId: WORKSPACE_ID })
    })

    it('only claims the steps nobody reported yet', async () => {
        await reportGettingStartedSteps(db.client, WORKSPACE_ID)

        const [claimed] = db.writes('workspace_getting_started')
        expect(claimed.payload).toEqual({ reported_at: expect.any(String) })
        expect(claimed.filters.map(filter => [filter.method, ...filter.args])).toEqual(
            expect.arrayContaining([
                ['eq', 'workspace_id', WORKSPACE_ID],
                ['is', 'reported_at', null],
            ]),
        )
    })

    it('reports nothing the second time around', async () => {
        unreported = [{ item: 'invite', done_at: '2026-10-08T09:00:00.000Z' }]
        await reportGettingStartedSteps(db.client, WORKSPACE_ID)
        await reportGettingStartedSteps(db.client, WORKSPACE_ID)

        expect(captureServer).toHaveBeenCalledTimes(1)
    })

    it('never fails its caller when analytics does', async () => {
        unreported = [{ item: 'schedule', done_at: '2026-10-08T09:00:00.000Z' }]
        vi.mocked(captureServer).mockRejectedValueOnce(new Error('posthog down'))

        await expect(reportGettingStartedSteps(db.client, WORKSPACE_ID)).resolves.toBeUndefined()
    })
})

describe('markGettingStarted', () => {
    it('reports the step it just wrote', async () => {
        unreported = [{ item: 'payment_method', done_at: '2026-10-08T09:00:00.000Z' }]
        await markGettingStarted(db.client, WORKSPACE_ID, ['payment_method'])

        expect(db.writes('workspace_getting_started').map(write => write.method)).toEqual(['upsert', 'update'])
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'getting_started_step_completed', { step: 'payment_method' }, expect.anything())
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('adds the trial day a step wins where the step lands, whether or not a board shows the list', async () => {
        const stored = fakeSupabase((table, calls) => {
            if (table === 'workspaces') return { data: workspace }
            if (table === 'workspace_getting_started' && !writeMethodOf(calls)) return { data: [{ item: 'ai_provider' }, { item: 'dismissed' }] }
            if (table === 'workspace_getting_started' && writeMethodOf(calls) === 'insert') return claim
            return undefined
        })
        await markGettingStarted(stored.client, WORKSPACE_ID, ['ai_provider'])

        expect(vi.mocked(extendTrial).mock.calls).toEqual([[WORKSPACE_ID, 'sub_1', 1, 'getting-started-ws-42-ai']])
    })
})

describe('skipGettingStartedStep', () => {
    it('writes the step already reported, and tells analytics of a skip, never of a completion', async () => {
        await skipGettingStartedStep(db.client, WORKSPACE_ID, 'invite')

        const writes = db.writes('workspace_getting_started')
        expect(writes.map(write => write.method)).toEqual(['upsert'])
        expect(writes[0].payload).toEqual({ workspace_id: WORKSPACE_ID, item: 'invite', reported_at: expect.any(String) })
        expect(captureServer).toHaveBeenCalledTimes(1)
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'getting_started_step_skipped', { step: 'invite' }, { uuid: expect.any(String), workspaceId: WORKSPACE_ID })
    })

    it('tells nobody when the step was already there', async () => {
        skipped = { data: [], error: null }
        await skipGettingStartedStep(db.client, WORKSPACE_ID, 'invite')

        expect(captureServer).not.toHaveBeenCalled()
    })

    it('fails when the row cannot be written', async () => {
        skipped = { data: null, error: { message: 'down' } }
        await expect(skipGettingStartedStep(db.client, WORKSPACE_ID, 'invite')).rejects.toThrow('down')
    })

    it('never fails its caller when analytics does', async () => {
        vi.mocked(captureServer).mockRejectedValueOnce(new Error('posthog down'))
        await expect(skipGettingStartedStep(db.client, WORKSPACE_ID, 'invite')).resolves.toBeUndefined()
    })
})

describe('markWorkToolConnected', () => {
    it('ticks the work tool step of the workspace, once', async () => {
        withServiceRole(db)
        markWorkToolConnected(WORKSPACE_ID)
        await vi.waitFor(() => expect(db.writes('workspace_getting_started').filter(write => write.method === 'upsert')).toEqual([expect.objectContaining({ payload: [{ workspace_id: WORKSPACE_ID, item: 'work_tool' }] })]))
    })
})

describe('catchUpEngineSteps', () => {
    const DONE_ELSEWHERE = new Set<GettingStartedItem>(['ai_provider', 'schedule'])

    beforeEach(() => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ conn: { host: 'box' } } as never)
        vi.mocked(supportsVault).mockResolvedValue(true)
    })

    const vaultItem = (overrides: Record<string, unknown> = {}) => ({ status: 'active', envKeys: [], tokens: [], config: {}, ...overrides })

    it.each([
        ['a key was typed for', { envKeys: ['HUBSPOT_TOKEN'] }],
        ['a field was filled for', { config: { subdomain: 'acme' } }],
        ['someone signed in to', { tokens: ['notion'] }],
        ['an account is connected to', { composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_1' } }],
    ])('counts an app of the Vault %s before the step existed', async (_what, connected) => {
        vi.mocked(listVaultItems).mockResolvedValue([vaultItem(connected)] as never)
        expect(await catchUpEngineSteps(db.client, WORKSPACE_ID, DONE_ELSEWHERE)).toEqual(['work_tool'])
    })

    it('does not count an entry still waiting for its form or its sign-in', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([vaultItem({ status: 'needs_auth', composio: { toolkit: 'gmail', serverName: 'gmail' } }), vaultItem({ status: 'needs_config' })] as never)
        expect(await catchUpEngineSteps(db.client, WORKSPACE_ID, DONE_ELSEWHERE)).toEqual([])
    })

    it('does not count an app installed with nothing typed, as an install does not', async () => {
        vi.mocked(listVaultItems).mockResolvedValue([vaultItem(), vaultItem({ config: { region: ' ' } })] as never)
        expect(await catchUpEngineSteps(db.client, WORKSPACE_ID, DONE_ELSEWHERE)).toEqual([])
    })

    it('reads nothing once the step is done', async () => {
        expect(await catchUpEngineSteps(db.client, WORKSPACE_ID, new Set<GettingStartedItem>([...DONE_ELSEWHERE, 'work_tool']))).toEqual([])
        expect(findWorkspaceEngine).not.toHaveBeenCalled()
    })
})
