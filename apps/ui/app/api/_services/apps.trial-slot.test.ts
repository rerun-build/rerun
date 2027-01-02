import { setBestEffortReporter } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { fakeSupabase, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { disconnectConnection, removeAppSlot } from './apps.service'

vi.mock('next/headers', () => import('@/test/request'))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', () => ({ assertAgentInWorkspace: vi.fn(), actorFromContext: vi.fn(), can: vi.fn(), visibleSpaceIds: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionOnAgent: vi.fn() }))
vi.mock('@/app/api/_auth/ownership', () => ({ AuthorizationError: class AuthorizationError extends Error {}, requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/apps/bindings', () => ({ syncAppConnector: vi.fn(async () => 1), dropWakeTrigger: vi.fn(), unbindAccount: vi.fn(), unbindConnection: vi.fn() }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()),
    stripe: (await import('@/ee/test/stripe-fake')).fakeStripe(),
}))

const { stripe } = await import('@/ee/lib/billing/stripe')

// Connecting an account on the trial puts its slot on the subscription at $0. Left there once the account
// is gone, it was charged with Pro and nothing could take it off (RER-2161).

const SLOT_REMOVED = ['sub_1', { items: [{ id: 'si_slot', deleted: true }], proration_behavior: 'none' }]

const subscriptionOf = (status: string, schedule: string | null = null) => ({
    id: 'sub_1',
    status,
    currency: 'usd',
    schedule,
    cancel_at_period_end: false,
    items: {
        data: [
            { id: 'si_base', quantity: 1, price: { id: 'price_base' } },
            { id: 'si_slot', quantity: 1, price: { id: 'price_whatsapp' } },
        ],
    },
})

let supabase: FakeSupabase

type Workspace = { status?: string; stripeStatus?: string; plan?: string; accounts?: number; schedule?: string | null }

function useWorkspace({ status = 'trialing', stripeStatus = status, plan = 'base', accounts = 0, schedule = null }: Workspace = {}) {
    const lifetime = plan === 'lifetime'
    const subscription_status = lifetime ? 'active' : status
    supabase = fakeSupabase((table, calls) => {
        if (table === 'workspaces') {
            return { data: { plan, billing_provider: 'stripe', stripe_subscription_id: lifetime ? null : 'sub_1', stripe_addons_subscription_id: lifetime ? 'sub_1' : null, subscription_status, boxes_archived_at: null } }
        }
        if (table === 'app_connections') {
            const one = calls.some(call => call.method === 'maybeSingle')
            return { data: one ? { provider_account_id: null, status: 'connected', unlisted_agent_id: null, ignore_unlisted: false, ask_before_posting: false } : Array.from({ length: accounts }, (_, i) => ({ id: `other-${i}`, status: 'connected', pause_reason: null })) }
        }
        return undefined
    })
    withServiceRole(supabase)
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7, subscription_status }, supabase: supabase.client } as never)
    vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(subscriptionOf(stripeStatus, schedule) as never)
}

const disconnected = () => expect(supabase.writes('app_connections')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ status: 'deleted' }) })])

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(stripe.subscriptions.update).mockReset()
    vi.stubEnv('STRIPE_PRICE_BASE', 'price_base')
    vi.stubEnv('STRIPE_PRICE_WHATSAPP_SLOT', 'price_whatsapp')
})

afterEach(() => setBestEffortReporter(null))

describe('giving back a slot on the trial', () => {
    it('takes an empty slot off the subscription and leaves the trial running', async () => {
        useWorkspace()
        await removeAppSlot('whatsapp')
        expect(vi.mocked(stripe.subscriptions.update).mock.calls).toEqual([SLOT_REMOVED])
    })

    it('releases a pending switch first, which would put the slot back', async () => {
        useWorkspace({ schedule: 'sub_sched_1' })
        await removeAppSlot('whatsapp')
        expect(stripe.subscriptionSchedules.release).toHaveBeenCalledExactlyOnceWith('sub_sched_1')
        expect(vi.mocked(stripe.subscriptions.update).mock.calls).toEqual([SLOT_REMOVED])
    })

    it('refuses a slot an account fills', async () => {
        useWorkspace({ accounts: 1 })
        await expect(removeAppSlot('whatsapp')).rejects.toMatchObject({ code: 'appSlotInUse' })
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('leaves the slots of a paid plan to the plan change', async () => {
        useWorkspace({ status: 'active' })
        await expect(removeAppSlot('whatsapp')).rejects.toMatchObject({ reason: 'not_entitled' })
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })
})

describe('disconnecting an account', () => {
    it('takes its trial slot off the subscription', async () => {
        useWorkspace()
        await disconnectConnection('whatsapp', 'conn-1')
        disconnected()
        expect(vi.mocked(stripe.subscriptions.update).mock.calls).toEqual([SLOT_REMOVED])
    })

    it.each([
        ['another account fills it', { accounts: 1 }],
        ['Pro has started and the workspace still reads as on its trial', { stripeStatus: 'active' }],
    ])('keeps the slot when %s', async (_label, workspace) => {
        useWorkspace(workspace)
        await disconnectConnection('whatsapp', 'conn-1')
        disconnected()
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it.each([
        ['the plan is paid', { status: 'active' }],
        ['the workspace is on a lifetime plan', { plan: 'lifetime' }],
    ])('keeps the slot without asking Stripe when %s', async (_label, workspace) => {
        useWorkspace(workspace)
        await disconnectConnection('whatsapp', 'conn-1')
        disconnected()
        expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled()
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('goes through when Stripe does not answer, and reports the slot left behind', async () => {
        const reporter = vi.fn()
        setBestEffortReporter(reporter)
        useWorkspace()
        vi.mocked(stripe.subscriptions.update).mockRejectedValue(new Error('Stripe is down'))
        await disconnectConnection('whatsapp', 'conn-1')
        disconnected()
        expect(reporter).toHaveBeenCalledExactlyOnceWith(expect.any(Error), 'apps: trial slot left on the subscription', { workspaceId: 7, slug: 'whatsapp' })
    })
})
