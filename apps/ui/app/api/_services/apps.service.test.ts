import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { actorFromContext, assertAgentInWorkspace, can, visibleSpaceIds } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { fakeSupabase, tableResolver, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { stripe } from '@/ee/lib/billing/stripe'
import { createLifetimeAddonsCheckout, removeLifetimeAddonSlot, resumeLifetimeAddons } from '@/ee/services/lifetime-addons.service'
import { deleteAccount, submitCheckpoint } from '@/lib/apps/linkup/client'
import { syncAppConnector, unbindAccount } from '@/lib/apps/bindings'
import { createTrigger, getTrigger, updateTrigger } from '@/lib/engine/client'
import { addPaidSlot } from '@/lib/apps/stripe-slots'
import { addAppSlot, attachAgentToConnection, detachAgentFromConnection, getAgentAppAccounts, getAppsOverview, removeAppSlot, setAgentWakeEvents, submitAppCheckpoint, takeSlot, type SlotClaim } from './apps.service'

vi.mock('next/headers', () => import('@/test/request'))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', () => ({ assertAgentInWorkspace: vi.fn(), actorFromContext: vi.fn(), can: vi.fn(), visibleSpaceIds: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionOnAgent: vi.fn() }))
vi.mock('@/app/api/_auth/ownership', () => ({
    AuthorizationError: class AuthorizationError extends Error {},
    requireWorkspaceContext: vi.fn(),
}))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/apps/bindings', () => ({ syncAppConnector: vi.fn(async () => 1), dropWakeTrigger: vi.fn(), unbindAccount: vi.fn(), unbindConnection: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ createTrigger: vi.fn(), deleteTrigger: vi.fn(), getTrigger: vi.fn(), updateTrigger: vi.fn(), EngineRequestError: class EngineRequestError extends Error {} }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun' })) }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()),
    stripe: (await import('@/ee/test/stripe-fake')).fakeStripe(),
}))
vi.mock('@/ee/services/lifetime-addons.service', () => ({
    adoptPendingLifetimeAddonsSubscription: vi.fn(async () => false),
    createLifetimeAddonsCheckout: vi.fn(async () => 'https://checkout.stripe.test/cs_1'),
    removeLifetimeAddonSlot: vi.fn(),
    resumeLifetimeAddons: vi.fn(),
    settleLifetimeAddonsCheckout: vi.fn(),
}))
vi.mock('@/lib/apps/stripe-slots', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/stripe-slots')>()), addPaidSlot: vi.fn(), addTrialSlot: vi.fn() }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/apps/linkup/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/linkup/client')>()), submitCheckpoint: vi.fn(), deleteAccount: vi.fn() }))

// An API key carries no browser session: the member it acts for arrives as the actor.
const KEY_ACTOR: Actor = { kind: 'user', userId: 'u-1', workspaceId: 7, role: 'member', boxScope: 'all' }

let supabase: FakeSupabase

function workspaceHoldsTheAccount(holds: boolean) {
    supabase = fakeSupabase((table, calls) => {
        if (table === 'app_connections') return { data: holds ? { status: 'connected' } : null }
        if (table === 'app_connection_agents' && !writeMethodOf(calls)) return { data: null }
        return undefined
    })
    withServiceRole(supabase)
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(assertPermissionOnAgent).mockImplementation(async agentId => ({ actor: KEY_ACTOR, agent: { id: agentId, engine_agent_id: 'engine-1' } }) as never)
    vi.mocked(requireWorkspaceContext).mockRejectedValue(new Error('no browser session'))
    vi.mocked(actorFromContext).mockReturnValue(KEY_ACTOR as never)
    vi.mocked(can).mockReturnValue(true)
    vi.mocked(visibleSpaceIds).mockResolvedValue('all')
})

describe('attachAgentToConnection', () => {
    it('binds the coworker to an account of the actor workspace, without a browser session', async () => {
        workspaceHoldsTheAccount(true)

        await attachAgentToConnection('linkedin', 'agent-1', 'conn-a', KEY_ACTOR)

        expect(assertPermissionOnAgent).toHaveBeenCalledWith('agent-1', 'apps.connect', KEY_ACTOR)
        expect(requireWorkspaceContext).not.toHaveBeenCalled()
        expect(supabase.chainsOn('app_connections')[0]).toContainEqual({ table: 'app_connections', method: 'eq', args: ['workspace_id', 7] })
        expect(supabase.writes('app_connection_agents')).toEqual([expect.objectContaining({ method: 'upsert', payload: { agent_id: 'agent-1', app_slug: 'linkedin', connection_id: 'conn-a' } })])
        expect(syncAppConnector).toHaveBeenCalledWith(supabase.client, 'agent-1', 'linkedin')
    })

    it('refuses an account only coworkers of Boxes the member does not see use', async () => {
        vi.mocked(can).mockReturnValue(false)
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['box-mine']))
        supabase = fakeSupabase((table, calls) => {
            if (table === 'app_connections') return { data: { status: 'connected' } }
            if (table === 'app_connection_agents' && !writeMethodOf(calls)) return { data: [{ agent_id: 'hidden', connection_id: 'conn-a' }] }
            if (table === 'agents') return { data: [{ id: 'hidden', name: 'Hidden', kind: 'coworker', space_id: 'box-other' }] }
            return undefined
        })
        withServiceRole(supabase)

        await expect(attachAgentToConnection('linkedin', 'agent-1', 'conn-a', KEY_ACTOR)).rejects.toThrow('accountNotFound')
        expect(supabase.writes('app_connection_agents')).toEqual([])
    })

    it('refuses an account the actor workspace does not hold', async () => {
        workspaceHoldsTheAccount(false)

        await expect(attachAgentToConnection('linkedin', 'agent-1', 'conn-elsewhere', KEY_ACTOR)).rejects.toThrow('accountNotFound')
        expect(supabase.writes('app_connection_agents')).toEqual([])
    })
})

describe('the accounts of a coworker', () => {
    const BINDINGS = [
        { agent_id: 'agent-1', app_slug: 'linkedin', connection_id: 'conn-a', wake_on_events: ['message_received'], trigger_slug: 'linkedin-events', created_at: '2026-11-01' },
        { agent_id: 'agent-1', app_slug: 'linkedin', connection_id: 'conn-b', wake_on_events: [], trigger_slug: null, created_at: '2026-11-02' },
    ]
    const CONNECTIONS = [
        { id: 'conn-a', workspace_id: 7, app_slug: 'linkedin', label: 'Ada', status: 'connected', provider_member_id: 'ada' },
        { id: 'conn-b', workspace_id: 7, app_slug: 'linkedin', label: 'Bea', status: 'connected', provider_member_id: 'bea-martin' },
    ]

    function coworker(bindings: object[] = BINDINGS) {
        supabase = fakeSupabase(tableResolver({ app_connection_agents: bindings, app_connections: CONNECTIONS }))
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u-1', supabase: supabase.client } as never)
        withServiceRole(supabase)
        vi.mocked(assertAgentInWorkspace).mockImplementation(async agentId => ({ id: agentId, engine_agent_id: 'engine-1' }) as never)
        vi.mocked(createTrigger).mockImplementation(async (_conn, _agent, { name }) => ({ slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''), token: 'tok' }) as never)
        const live = { slug: 'linkedin-events', token: 'tok', body: 'Mine.', methods: ['POST'], enabled: true, verification: null, managedBy: 'linkedin' }
        vi.mocked(getTrigger).mockResolvedValue(live as never)
        vi.mocked(updateTrigger).mockResolvedValue(live as never)
    }

    it('are listed in the order it got them, each with its own wake-ups', async () => {
        coworker()
        expect(await getAgentAppAccounts('linkedin', 'agent-1')).toEqual([
            { connectionId: 'conn-a', label: 'Ada', status: 'connected', wakeOnEvents: ['message_received'] },
            { connectionId: 'conn-b', label: 'Bea', status: 'connected', wakeOnEvents: [] },
        ])
    })

    it('wake it through a trigger each, the first under the name it always had', async () => {
        coworker()
        await setAgentWakeEvents('linkedin', 'agent-1', 'conn-b', ['accepted_invitation'])
        expect(vi.mocked(createTrigger).mock.calls[0][2].name).toBe('LinkedIn events (bea-martin)')
        expect(supabase.writes('app_connection_agents')).toEqual([expect.objectContaining({ payload: expect.objectContaining({ wake_on_events: ['accepted_invitation'], trigger_slug: 'linkedin-events-bea-martin', trigger_token: 'tok' }) })])
        expect(supabase.chainsOn('app_connection_agents').at(-1)).toContainEqual({ table: 'app_connection_agents', method: 'eq', args: ['connection_id', 'conn-b'] })

        vi.mocked(createTrigger).mockClear()
        coworker([BINDINGS[1]])
        await setAgentWakeEvents('linkedin', 'agent-1', 'conn-b', ['accepted_invitation'])
        expect(vi.mocked(createTrigger).mock.calls[0][2].name).toBe('LinkedIn events')
    })

    it('change their events without a new trigger, and pause only their own when they are switched off', async () => {
        coworker()
        await setAgentWakeEvents('linkedin', 'agent-1', 'conn-a', ['message_received', 'invitation_received', 'not_an_event'])
        expect(createTrigger).not.toHaveBeenCalled()
        expect(supabase.writes('app_connection_agents')[0].payload).toMatchObject({ wake_on_events: ['message_received', 'invitation_received'], trigger_slug: 'linkedin-events' })

        await setAgentWakeEvents('linkedin', 'agent-1', 'conn-a', [])
        expect(updateTrigger).toHaveBeenCalledExactlyOnceWith(undefined, 'engine-1', 'linkedin-events', { enabled: false })
        await expect(setAgentWakeEvents('linkedin', 'agent-1', 'conn-c', ['message_received'])).rejects.toMatchObject({ code: 'appPickAccountFirst' })
    })

    it('are taken off one at a time', async () => {
        coworker()
        await detachAgentFromConnection('linkedin', 'agent-1', 'conn-a', KEY_ACTOR)
        expect(assertPermissionOnAgent).toHaveBeenCalledWith('agent-1', 'apps.connect', KEY_ACTOR)
        expect(unbindAccount).toHaveBeenCalledExactlyOnceWith(supabase.client, 7, 'agent-1', 'conn-a', 'linkedin')
        expect(syncAppConnector).toHaveBeenCalledWith(supabase.client, 'agent-1', 'linkedin')
    })
})

type WorkspaceRow = { plan: string; stripe_subscription_id: string | null; stripe_addons_subscription_id: string | null; subscription_status: string; boxes_archived_at: string | null }

const LIFETIME: WorkspaceRow = { plan: 'lifetime', stripe_subscription_id: null, stripe_addons_subscription_id: null, subscription_status: 'active', boxes_archived_at: null }

function slotsSubscription(status: string, linkedinSlots: number, fields: Record<string, unknown> = {}) {
    return { id: 'sub_addons', status, cancel_at_period_end: false, metadata: { kind: 'lifetime_addons' }, items: { data: [{ id: 'si_1', price: { id: 'price_linkedin_slot' }, quantity: linkedinSlots, current_period_end: 1_800_000_000 }] }, ...fields }
}

function useWorkspace(row: WorkspaceRow, connections: { id: string; status: string; pause_reason: string | null; created_at?: string }[] = []) {
    supabase = fakeSupabase(table => {
        if (table === 'workspaces') return { data: row }
        if (table === 'app_connections') return { data: connections }
        return undefined
    })
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, supabase: supabase.client } as never)
}

describe('slots of a lifetime workspace', () => {
    it('sends its first slot to Checkout, with the free trial', async () => {
        useWorkspace(LIFETIME)

        await expect(addAppSlot('linkedin', 'req-1', 'usd')).resolves.toEqual({ trialSlot: false, checkoutUrl: 'https://checkout.stripe.test/cs_1' })
        expect(createLifetimeAddonsCheckout).toHaveBeenCalledWith('linkedin', 'linkedin_slot', 'req-1', { trial: true, currency: 'usd' })
    })

    it('offers no second trial once a slots subscription has ended', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_old' })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(slotsSubscription('canceled', 1) as never)

        await addAppSlot('linkedin', 'req-1', 'usd')
        expect(createLifetimeAddonsCheckout).toHaveBeenCalledWith('linkedin', 'linkedin_slot', 'req-1', { trial: false, currency: 'usd' })
    })

    it('tells the overview to start with Checkout', async () => {
        useWorkspace(LIFETIME)

        await expect(getAppsOverview('linkedin')).resolves.toMatchObject({ subscribed: true, lifetime: true, slotsCheckout: true, slotsCheckoutTrialDays: 5, allowance: 'buy_slot' })
    })

    it('sells nothing to an AppSumo workspace', async () => {
        useWorkspace({ ...LIFETIME, plan: 'lifetime_restricted' })

        await expect(addAppSlot('linkedin', 'req-1', 'usd')).rejects.toMatchObject({ reason: 'not_entitled' })
        expect(createLifetimeAddonsCheckout).not.toHaveBeenCalled()
    })

    it('holds one slot per app while its trial runs', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(slotsSubscription('trialing', 1) as never)

        await expect(addAppSlot('linkedin', 'req-1', 'usd')).rejects.toMatchObject({ reason: 'needs_slot', code: 'appSlotsTrialOneSlot' })
    })

    it('bills one more slot on its slots subscription once paid', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' })
        const subscription = slotsSubscription('active', 1)
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(subscription as never)

        await expect(addAppSlot('linkedin', 'req-1', 'usd')).resolves.toEqual({ trialSlot: false, checkoutUrl: null })
        expect(addPaidSlot).toHaveBeenCalledWith(subscription, 'linkedin_slot', 'slot-req-1')
    })

    it('keeps the slot given back instead of billing a second one', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' })
        const ending = slotsSubscription('active', 1, { cancel_at_period_end: true })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(ending as never)
        vi.mocked(resumeLifetimeAddons).mockResolvedValue(slotsSubscription('active', 1) as never)

        await expect(addAppSlot('linkedin', 'req-1', 'usd')).resolves.toEqual({ trialSlot: false, checkoutUrl: null })
        expect(resumeLifetimeAddons).toHaveBeenCalledWith(ending)
        expect(addPaidSlot).not.toHaveBeenCalled()
    })

    it('runs on a subscription set to end with nothing but a size given back, once it carries the new slot', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' })
        const ending = slotsSubscription('active', 0, { cancel_at_period_end: true })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(ending as never)
        vi.mocked(resumeLifetimeAddons).mockResolvedValue(ending as never)

        await expect(addAppSlot('linkedin', 'req-1', 'usd')).resolves.toEqual({ trialSlot: false, checkoutUrl: null })
        expect(addPaidSlot).toHaveBeenCalledWith(ending, 'linkedin_slot', 'slot-req-1')
        expect(resumeLifetimeAddons).toHaveBeenCalledTimes(2)
    })

    it.each([
        ['a slot set to end', 1, { cancel_at_period_end: true }, { slots: 1, priceCents: 900 }],
        ['every slot set to end', 3, { cancel_at_period_end: true }, { slots: 3, priceCents: 2700 }],
        ['the slots of a subscription in euros', 2, { cancel_at_period_end: true, currency: 'eur' }, { slots: 2, priceCents: 1700 }],
        ['nothing while the slots run on', 1, {}, null],
    ])('says the next account puts back on the bill %s', async (_, slots, fields, resumes) => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' })
        withServiceRole(supabase)
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(slotsSubscription('active', slots, fields) as never)

        await expect(getAppsOverview('linkedin')).resolves.toMatchObject({ allowance: 'free_slot', resumes })
    })

    it('counts the slot of another app that a trial account brings back with its own', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' })
        withServiceRole(supabase)
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(slotsSubscription('trialing', 1, { cancel_at_period_end: true }) as never)

        await expect(getAppsOverview('whatsapp')).resolves.toMatchObject({ allowance: 'workspace_trial_slot', stripeSlots: 0, resumes: { slots: 2, priceCents: 1800 } })
    })

    it('gives back a slot no account holds', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' }, [{ id: 'c1', status: 'connected', pause_reason: null }])
        const subscription = slotsSubscription('active', 2)
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(subscription as never)

        await removeAppSlot('linkedin')
        expect(removeLifetimeAddonSlot).toHaveBeenCalledWith(subscription, 'linkedin_slot')
    })

    it('refuses to give back a slot an account holds', async () => {
        useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' }, [{ id: 'c1', status: 'connected', pause_reason: null }])
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(slotsSubscription('active', 1) as never)

        await expect(removeAppSlot('linkedin')).rejects.toMatchObject({ code: 'appSlotInUse' })
        expect(removeLifetimeAddonSlot).not.toHaveBeenCalled()
    })
})

// A web slot given back stays on the subscription until the renewal: an account connected before then
// brings it back only when no slot bought in the mobile app's store holds that account (RER-1847).
describe('an account connected while the slots subscription of a lifetime workspace is set to end', () => {
    const ending = slotsSubscription('active', 1, { cancel_at_period_end: true })
    const account = (id: string, status = 'connected') => ({ id, status, pause_reason: null, ask_before_posting: false })

    beforeEach(() => useWorkspace({ ...LIFETIME, stripe_addons_subscription_id: 'sub_addons' }))

    async function connect(state: Pick<SlotClaim['state'], 'storeSlots' | 'holding'>) {
        const claim = { allowance: 'free_slot', state: { workspaceId: 7, lifetime: true, subscription: ending, ...state } } as unknown as SlotClaim
        await takeSlot(supabase.client as never, 'linkedin', claim, 'conn-new', 'member-1')
    }

    it.each([
        ['is in the holding already', [account('conn-new', 'connecting')]],
        ['is not open yet', []],
    ])('leaves the web slot given back when the store holds the account, whose row %s', async (_label, holding) => {
        await connect({ storeSlots: 1, holding })
        expect(resumeLifetimeAddons).not.toHaveBeenCalled()
    })

    it('keeps the web slot when the store sold none', async () => {
        await connect({ storeSlots: 0, holding: [account('conn-new', 'connecting')] })
        expect(resumeLifetimeAddons).toHaveBeenCalledExactlyOnceWith(ending)
    })

    it('keeps the web slot when the store’s are all taken by other accounts', async () => {
        await connect({ storeSlots: 1, holding: [account('conn-old'), account('conn-new', 'connecting')] })
        expect(resumeLifetimeAddons).toHaveBeenCalledExactlyOnceWith(ending)
    })
})

const CLIENT: WorkspaceRow = { plan: 'organization', stripe_subscription_id: null, stripe_addons_subscription_id: null, subscription_status: 'active', boxes_archived_at: null }

function useClientWorkspace(given: number, connections: { id: string; status: string; pause_reason: string | null }[] = [], row: WorkspaceRow = CLIENT) {
    supabase = fakeSupabase(table => {
        if (table === 'workspaces') return { data: row }
        if (table === 'workspace_apps') return { data: { slots: given, status: 'active', trial_ends_at: null, trial_settled_at: null } }
        if (table === 'app_connections') return { data: connections }
        return undefined
    })
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, supabase: supabase.client } as never)
}

const ACCOUNT = { label: null, pause_reason: null, paused_until: null, created_at: '2026-12-01T00:00:00Z', status: 'connected' }

function useAccountsAcrossBoxes() {
    supabase = fakeSupabase(table => {
        if (table === 'workspaces') return { data: CLIENT }
        if (table === 'workspace_apps') return { data: { slots: 4, status: 'active', trial_ends_at: null, trial_settled_at: null } }
        if (table === 'app_connections') return { data: ['c-mine', 'c-hidden', 'c-free', 'c-chief'].map(id => ({ ...ACCOUNT, id })) }
        if (table === 'app_connection_agents')
            return {
                data: [
                    { agent_id: 'mine', connection_id: 'c-mine' },
                    { agent_id: 'hidden', connection_id: 'c-mine' },
                    { agent_id: 'hidden', connection_id: 'c-hidden' },
                    { agent_id: 'chief', connection_id: 'c-chief' },
                ],
            }
        if (table === 'agents')
            return {
                data: [
                    { id: 'mine', name: 'Mine', kind: 'coworker', space_id: 'box-mine' },
                    { id: 'hidden', name: 'Hidden', kind: 'coworker', space_id: 'box-other' },
                    { id: 'chief', name: 'Chief of Staff', kind: 'foreman', space_id: null },
                ],
            }
        return undefined
    })
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, supabase: supabase.client } as never)
}

describe('the accounts a member limited to some Boxes reaches', () => {
    beforeEach(() => {
        useAccountsAcrossBoxes()
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['box-mine']))
    })

    it('lists the accounts used in their Boxes, by the Chief of Staff or by nobody, naming only the coworkers they see, and counts every account', async () => {
        vi.mocked(can).mockReturnValue(false)
        const overview = await getAppsOverview('whatsapp')
        expect(overview.connections.map(connection => [connection.id, connection.agents.map(agent => agent.name)])).toEqual([
            ['c-mine', ['Mine']],
            ['c-free', []],
            ['c-chief', ['Chief of Staff']],
        ])
        expect(overview.accountCount).toBe(4)
    })

    it('lists every account to a role that manages the paid apps', async () => {
        const overview = await getAppsOverview('whatsapp')
        expect(overview.connections.map(connection => [connection.id, connection.agents.map(agent => agent.name)])).toEqual([
            ['c-mine', ['Mine', 'Hidden']],
            ['c-hidden', ['Hidden']],
            ['c-free', []],
            ['c-chief', ['Chief of Staff']],
        ])
        expect(overview.accountCount).toBe(4)
    })
})

describe('the accounts an organization gives a client workspace', () => {
    it('lets it connect up to what it was given, with no Stripe of its own and nothing to buy', async () => {
        useClientWorkspace(2, [{ id: 'c1', status: 'connected', pause_reason: null }])

        await expect(getAppsOverview('whatsapp')).resolves.toMatchObject({ managed: true, subscribed: true, stripeSlots: 2, allowance: 'free_slot', subscriberTrialEndsAt: null, lifetime: false })
        expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled()
    })

    it('asks for more once every account it was given is taken, never for a trial', async () => {
        useClientWorkspace(1, [{ id: 'c1', status: 'connected', pause_reason: null }])
        await expect(getAppsOverview('whatsapp')).resolves.toMatchObject({ managed: true, allowance: 'buy_slot' })

        useClientWorkspace(0)
        await expect(getAppsOverview('linkedin')).resolves.toMatchObject({ allowance: 'buy_slot' })
    })

    it('never buys a slot itself', async () => {
        useClientWorkspace(1, [{ id: 'c1', status: 'connected', pause_reason: null }])

        await expect(addAppSlot('whatsapp', 'req-1', 'usd')).rejects.toThrow('managedWorkspace')
        expect(addPaidSlot).not.toHaveBeenCalled()
        expect(createLifetimeAddonsCheckout).not.toHaveBeenCalled()
    })

    it('connects nothing while its organization is suspended', async () => {
        useClientWorkspace(2, [], { ...CLIENT, subscription_status: 'canceled' })

        await expect(getAppsOverview('whatsapp')).resolves.toMatchObject({ managed: true, subscribed: false })
    })
})

// Linkup keeps one account per WhatsApp number or LinkedIn profile and hands it back to a second
// sign-in, which the unique index on provider_account_id then refuses (RER-171).
describe('an account Linkup already holds', () => {
    const CONNECTING = { id: 'conn-new', workspace_id: 7, app_slug: 'whatsapp', status: 'connecting', provider_account_id: 'acc-pending', provider_webhook_id: null, label: null }

    function linkupHandsBack(accountId: string, otherRows: object[]) {
        const rows = tableResolver({ app_connections: [CONNECTING, ...otherRows] })
        supabase = fakeSupabase((table, calls) => {
            const update = calls.find(call => call.method === 'update')
            if (update && 'provider_account_id' in (update.args[0] as object)) return { error: { code: '23505', message: 'duplicate key value violates unique constraint "app_connections_provider_account_idx"' } }
            return rows(table, calls)
        })
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u-1', supabase: supabase.client } as never)
        vi.mocked(submitCheckpoint).mockResolvedValue({ status: 'connected', accountId })
    }

    it('says the account is connected to another workspace when this one does not hold it', async () => {
        linkupHandsBack('acc-taken', [{ id: 'conn-elsewhere', workspace_id: 8, app_slug: 'whatsapp', status: 'connected', provider_account_id: 'acc-taken', label: '+33 6 00 00 00 00' }])

        await expect(submitAppCheckpoint('whatsapp', 'conn-new')).rejects.toMatchObject({ reason: 'duplicate', code: 'appAccountInOtherWorkspace', params: { provider: 'WhatsApp' } })
        expect(supabase.writes('app_connections')).toContainEqual(expect.objectContaining({ payload: expect.objectContaining({ status: 'deleted' }) }))
        expect(deleteAccount).not.toHaveBeenCalled()
    })

    it('says the account is already in this workspace when one of its connections holds it', async () => {
        linkupHandsBack('acc-taken', [{ id: 'conn-old', workspace_id: 7, app_slug: 'whatsapp', status: 'connected', provider_account_id: 'acc-taken', label: '+33 6 00 00 00 00' }])

        await expect(submitAppCheckpoint('whatsapp', 'conn-new')).rejects.toMatchObject({ reason: 'duplicate', code: 'appAccountAlreadyConnected', params: { provider: 'WhatsApp' } })
        expect(deleteAccount).not.toHaveBeenCalled()
    })
})
