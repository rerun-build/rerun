import { captureServer, deterministicUuid } from '@rerun/analytics/server'
import { setBestEffortReporter } from '@rerun/contracts'
import type Stripe from 'stripe'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { fakeSupabase } from '@/test/supabase-fake'
import { reportActionLinkUsed, reportSubscriptionTransition, reportTrialConverted, reportWhiteLabelCheckoutAbandoned, reportWhiteLabelTrial } from './billing-analytics.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('./billing', () => ({ findWorkspaceId: vi.fn() }))
vi.mock('@rerun/analytics/server', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/analytics/server')>()), captureServer: vi.fn() }))

const WORKSPACE_ID = 42
const getUserById = vi.fn()
let owners: { user_id: string }[]
let ownedBy: { organization_id: string }[]
let renewed: { ended_at: string | null } | null

function subscription(overrides: Record<string, unknown> = {}): Stripe.Subscription {
    return {
        id: 'sub_1',
        status: 'active',
        customer: 'cus_1',
        currency: 'usd',
        metadata: { plan: 'base' },
        items: { data: [{ price: { id: 'price_base', recurring: { interval: 'month' } }, quantity: 1 }] },
        ...overrides,
    } as unknown as Stripe.Subscription
}

afterEach(() => setBestEffortReporter(null))

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    owners = [{ user_id: 'user_1' }]
    ownedBy = []
    renewed = { ended_at: '2026-12-01T00:00:00Z' }
    const db = fakeSupabase((table, calls) => {
        if (table === 'organization_members') return { data: calls.some(call => call.method === 'eq' && call.args[0] === 'user_id') ? ownedBy : owners }
        if (table === 'organizations') return { data: renewed }
        if (table === 'workspace_members') return { data: owners }
        if (table === 'agents') return { count: calls.some(call => call.method === 'eq' && call.args[0] === 'disabled_reason') ? 2 : 4 }
    })
    vi.mocked(createServiceRoleClient).mockReturnValue(Object.assign(db.client, { auth: { admin: { getUserById } } }))
    getUserById.mockResolvedValue({ data: { user: { email: 'owner@rerun.test' } } })
})

describe('reportActionLinkUsed', () => {
    const link = { action: 'trial', userId: 'user_1', workspaceId: WORKSPACE_ID, expiresAt: 0 } as const
    const clickedAt = new Date('2027-01-01T12:00:00Z')

    it('names the step and the email it came from, under the person of the link, at the time of the click', async () => {
        await reportActionLinkUsed(link, clickedAt, 'card_abandoned_24h')
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'action_link_used', { workspace_id: WORKSPACE_ID, action: 'trial', sequence: 'card_abandoned_24h' }, { timestamp: clickedAt })
    })

    it('leaves the sequence out of a link no email wrote', async () => {
        await reportActionLinkUsed({ ...link, action: 'credit' }, clickedAt)
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'action_link_used', { workspace_id: WORKSPACE_ID, action: 'credit' }, { timestamp: clickedAt })
    })

    it('never fails the step it reports', async () => {
        vi.mocked(captureServer).mockRejectedValueOnce(new Error('PostHog is down'))
        await expect(reportActionLinkUsed(link, clickedAt)).resolves.toBeUndefined()
    })
})

describe('reportSubscriptionTransition', () => {
    it('reports a trial started with a card', async () => {
        await reportSubscriptionTransition(subscription({ status: 'trialing' }), WORKSPACE_ID, null)

        expect(captureServer).toHaveBeenCalledWith(
            'owner@rerun.test',
            'trial_started',
            expect.objectContaining({ workspace_id: WORKSPACE_ID, user_id: 'user_1', billing_provider: 'stripe', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', billing_period: 'monthly', trial_type: 'card_required_5d' }),
            { uuid: deterministicUuid('trial_started:sub_1') },
        )
    })

    it('reports a trial started without a card when a missing payment method cancels it', async () => {
        await reportSubscriptionTransition(subscription({ status: 'trialing', trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } }), WORKSPACE_ID, 'canceled')
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'trial_started', expect.objectContaining({ trial_type: 'no_card_5d' }), expect.anything())
    })

    it.each([
        ['ios', 'ios'],
        ['android', 'android'],
        ['web', 'web'],
        [undefined, 'web'],
        ['somewhere', 'web'],
    ])('reports a trial started from %s as started from %s', async (origin, reported) => {
        await reportSubscriptionTransition(subscription({ status: 'trialing', metadata: { plan: 'base', ...(origin ? { origin } : {}) } }), WORKSPACE_ID, null)
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'trial_started', expect.objectContaining({ origin: reported }), expect.anything())
    })

    it('marks a trial the billing link of an email started, and no other', async () => {
        await reportSubscriptionTransition(subscription({ status: 'trialing', metadata: { plan: 'base', source: 'action_link' } }), WORKSPACE_ID, null)
        expect(captureServer).toHaveBeenLastCalledWith('owner@rerun.test', 'trial_started', expect.objectContaining({ source: 'action_link' }), expect.anything())
        await reportSubscriptionTransition(subscription({ status: 'trialing', metadata: { plan: 'base', source: 'elsewhere' } }), WORKSPACE_ID, null)
        expect(captureServer).toHaveBeenLastCalledWith('owner@rerun.test', 'trial_started', expect.not.objectContaining({ source: expect.anything() }), expect.anything())
    })

    it('reports the monthly revenue of the subscription, a legacy price included', async () => {
        await reportSubscriptionTransition(subscription(), WORKSPACE_ID, null)
        await reportSubscriptionTransition(subscription({ id: 'sub_2', items: { data: [{ price: { id: 'price_base_yearly', recurring: { interval: 'year' } }, quantity: 1 }] } }), WORKSPACE_ID, null)
        await reportSubscriptionTransition(subscription({ id: 'sub_3', items: { data: [{ price: { id: 'price_base_49', currency: 'usd', unit_amount: 4900, recurring: { interval: 'month' } }, quantity: 1 }] } }), WORKSPACE_ID, null)
        await reportSubscriptionTransition(subscription({ id: 'sub_4', items: { data: [{ price: { id: 'price_base_49_yearly', currency: 'usd', unit_amount: 46800, recurring: { interval: 'year' } }, quantity: 1 }] } }), WORKSPACE_ID, null)

        expect(vi.mocked(captureServer).mock.calls.map(([, , properties]) => (properties as { mrr: number }).mrr)).toEqual([29, 23, 49, 39])
    })

    it('reports a subscription started straight from nothing', async () => {
        await reportSubscriptionTransition(subscription(), WORKSPACE_ID, 'canceled')
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'subscription_started', expect.not.objectContaining({ trial_type: expect.anything() }), { uuid: deterministicUuid('subscription_started:sub_1') })
    })

    it('reports what the trial ran as it turns into the plan', async () => {
        await reportSubscriptionTransition(subscription({ status: 'active' }), WORKSPACE_ID, 'trialing')
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'trial_ended', expect.objectContaining({ workspace_id: WORKSPACE_ID, stripe_subscription_id: 'sub_1', active_coworkers: 4, switched_off_coworkers: 2 }), {
            uuid: deterministicUuid('trial_ended:sub_1'),
        })
    })

    it.each([
        ['active', 'active'],
        ['past_due', 'active'],
        ['unpaid', 'active'],
        ['trialing', 'trialing'],
        ['active', 'canceled'],
    ])('reports nothing for %s to %s', async (previous, current) => {
        await reportSubscriptionTransition(subscription({ status: current }), WORKSPACE_ID, previous)
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('reports nothing when the workspace has no owner', async () => {
        owners = []
        await reportSubscriptionTransition(subscription(), WORKSPACE_ID, null)
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('swallows a capture failure', async () => {
        vi.mocked(captureServer).mockRejectedValue(new Error('posthog down'))
        await expect(reportSubscriptionTransition(subscription(), WORKSPACE_ID, null)).resolves.toBeUndefined()
    })

    it('swallows an owner lookup failure', async () => {
        getUserById.mockRejectedValue(new Error('auth down'))
        await expect(reportSubscriptionTransition(subscription(), WORKSPACE_ID, null)).resolves.toBeUndefined()
        expect(captureServer).not.toHaveBeenCalled()
    })
})

describe('reportTrialConverted', () => {
    const TRIAL_END = 1_800_000_000

    it('reports the conversion of a subscription that had a trial', async () => {
        await reportTrialConverted(subscription({ trial_end: TRIAL_END }), WORKSPACE_ID)
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'trial_converted', expect.objectContaining({ workspace_id: WORKSPACE_ID, stripe_subscription_id: 'sub_1' }), {
            uuid: deterministicUuid('trial_converted:sub_1'),
        })
    })

    it('reports nothing for a subscription taken without a trial', async () => {
        await reportTrialConverted(subscription({ trial_end: null }), WORKSPACE_ID)
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('reports nothing when the workspace has no owner', async () => {
        owners = []
        await reportTrialConverted(subscription({ trial_end: TRIAL_END }), WORKSPACE_ID)
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('swallows a capture failure', async () => {
        vi.mocked(captureServer).mockRejectedValue(new Error('posthog down'))
        await expect(reportTrialConverted(subscription({ trial_end: TRIAL_END }), WORKSPACE_ID)).resolves.toBeUndefined()
    })
})

describe('reportWhiteLabelTrial', () => {
    const organizationSubscription = () => subscription({ id: 'sub_org', metadata: { kind: 'organization_subscription' }, items: { data: [{ price: { id: 'price_white_label' }, quantity: 12 }] } })

    it('tells the trial under the email of the first owner, the identity of the web', async () => {
        await reportWhiteLabelTrial('white_label_trial_started', 'org_1', organizationSubscription())
        expect(getUserById).toHaveBeenCalledWith('user_1')
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'white_label_trial_started', { organization_id: 'org_1', subscription_id: 'sub_org', workspaces: 12 }, { uuid: deterministicUuid('white_label_trial_started:sub_org') })
    })

    it('tells nothing for an owner without an email', async () => {
        getUserById.mockResolvedValue({ data: { user: { email: null } } })
        await reportWhiteLabelTrial('white_label_trial_converted', 'org_1', organizationSubscription())
        expect(captureServer).not.toHaveBeenCalled()
    })
})

describe('reportWhiteLabelCheckoutAbandoned', () => {
    function checkout(metadata: Record<string, string>): Stripe.Checkout.Session {
        return { id: 'cs_1', metadata: { kind: 'organization_subscription', user_id: 'user_9', name: 'Acme', slug: 'acme', workspaces: '12', terms_version: '1', ...metadata } } as unknown as Stripe.Checkout.Session
    }

    it('tells an expired Checkout under the email of the account that opened it', async () => {
        await reportWhiteLabelCheckoutAbandoned(checkout({}))
        expect(getUserById).toHaveBeenCalledWith('user_9')
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'white_label_checkout_abandoned', { checkout_session_id: 'cs_1', workspaces: 12 }, { uuid: deterministicUuid('white_label_checkout_abandoned:cs_1') })
    })

    it('carries the organization of a renewal', async () => {
        await reportWhiteLabelCheckoutAbandoned(checkout({ organization_id: 'org_1' }))
        expect(captureServer).toHaveBeenCalledWith('owner@rerun.test', 'white_label_checkout_abandoned', expect.objectContaining({ organization_id: 'org_1' }), expect.anything())
    })

    it('tells nothing for a Checkout that is not the white label, nor for an account without an email', async () => {
        await reportWhiteLabelCheckoutAbandoned({ id: 'cs_2', metadata: { plan: 'base' } } as unknown as Stripe.Checkout.Session)
        getUserById.mockResolvedValue({ data: { user: { email: null } } })
        await reportWhiteLabelCheckoutAbandoned(checkout({}))
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('tells nothing once the agency paid on another Checkout', async () => {
        ownedBy = [{ organization_id: 'org_2' }]
        await reportWhiteLabelCheckoutAbandoned(checkout({}))
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('tells nothing for a renewal whose organization runs again', async () => {
        renewed = { ended_at: null }
        await reportWhiteLabelCheckoutAbandoned(checkout({ organization_id: 'org_1' }))
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('reports an account that Supabase Auth could not read, instead of losing it quietly', async () => {
        const reporter = vi.fn()
        setBestEffortReporter(reporter)
        const failure = Object.assign(new Error('auth down'), { status: 500 })
        getUserById.mockResolvedValue({ data: { user: null }, error: failure })
        await reportWhiteLabelCheckoutAbandoned(checkout({}))
        expect(captureServer).not.toHaveBeenCalled()
        expect(reporter).toHaveBeenCalledWith(failure, 'account email not read', expect.objectContaining({ userId: expect.any(String) }))
    })

    it('swallows a failure, so the webhook is not delivered again', async () => {
        getUserById.mockRejectedValue(new Error('auth down'))
        await expect(reportWhiteLabelCheckoutAbandoned(checkout({}))).resolves.toBeUndefined()
    })
})
