import type Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { whiteLabelMonthlyCents, type Currency } from '@rerun/contracts'

import type { NewClient } from '@/ee/lib/organizations/new-client'
import { ADMIN, AGENCY_HOME, CLIENT, memberRow, NORDLYS, organizationContext, organizationRow, organizationWorld, OWNER, type OrganizationWorld } from '@/ee/test/organization-world'
import type { FakeStripe } from '@/ee/test/stripe-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    stripe: null as unknown as FakeStripe,
    announce: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => ({ ok: true, id: 'email' })),
    invite: vi.fn(async () => ({ ok: true, id: null })),
    fits: vi.fn(async () => {}),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: async () => ({ id: OWNER, email: 'owner@nordlys.test', is_anonymous: false }) }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<object>()),
    get stripe() {
        return mocks.stripe
    },
}))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationBillingEmail: mocks.sendEmail }))
vi.mock('@/lib/email/recipient', async () => {
    const { EMAILS } = await import('@/ee/test/organization-world')
    return { loadEmailRecipient: async (_supabase: unknown, userId: string) => (EMAILS[userId] ? { email: EMAILS[userId] } : null) }
})
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en', workspaceLocale: async () => 'en' }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'fr' }))
vi.mock('@/lib/app-origin', () => ({ getAppOrigin: async () => 'https://app.test' }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'ai.nordlys.test', 'x-forwarded-proto': 'https' }) }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@/ee/services/billing-ad-conversions.service', () => ({ reportWhiteLabelTrialAdConversion: vi.fn() }))
vi.mock('@/ee/services/billing-analytics.service', () => ({ reportWhiteLabelTrial: vi.fn() }))
vi.mock('@/ee/services/organization-ai-profiles.service', () => ({ assertAiProfileFits: mocks.fits }))
vi.mock('@/ee/lib/billing/stop-billing', () => ({ stopBilling: vi.fn(async () => null) }))
vi.mock('@/lib/apps/lifecycle', () => ({ syncWorkspaceAppsSafely: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: vi.fn(async () => {}) }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))
vi.mock('@rerun/cloud/organizations.server', () => ({
    announceNewOrganization: mocks.announce,
    organizationBrandOfWorkspace: async () => null,
    archiveOrganizationMachine: vi.fn(async () => {}),
    restoreOrganizationMachine: vi.fn(async () => {}),
    readOrganizationMachine: vi.fn(async () => null),
    readOrganizationMachines: vi.fn(async () => new Map()),
}))
vi.mock('@rerun/cloud/engines', async importOriginal => ({ ...(await importOriginal<object>()), listWorkspaceRegions: async () => [{ id: 'eu', available: true }], readWorkspaceRegion: async () => null }))
vi.mock('@rerun/cloud/account', () => ({ destroyWorkspaceMachine: vi.fn(async () => {}), subscriptionStillCharges: async () => false }))
vi.mock('@rerun/cloud/illustrations', () => ({ ILLUSTRATION_ENTRIES: [] }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: true, sendWorkspaceInviteEmail: mocks.invite, BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn(async () => 'https://app.test/og') }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))
vi.mock('@/trigger/sync-agent-activation', () => ({ requestAgentActivationSync: vi.fn(async () => {}) }))

const { createPlanCheckout, createWaitingClient, readWaitingClient } = await import('./organization-activation.service')
const signup = await import('./organization-signup.service')
const { fakeStripe } = await import('@/ee/test/stripe-fake')

const PRICE = 'price_white_label'
const TRIAL_END = Date.UTC(2027, 0, 5) / 1000
const GLOBEX: NewClient = { name: 'Globex', invites: [{ email: 'hank@globex.test', role: 'admin' }], region: 'eu', aiData: null, aiProfileId: null, iconUrl: null, locale: 'fr' }
let world: OrganizationWorld

const organization = () => world.rows('organizations').find(row => row.id === NORDLYS)!
const clients = () => world.rows('workspaces').filter(row => row.organization_id === NORDLYS)
const context = () => organizationContext(world)

function open(overrides: Record<string, unknown> = {}, before?: Parameters<typeof organizationWorld>[1]) {
    world = organizationWorld({ organizations: [organizationRow({ billing: 'stripe', max_workspaces: 0, ...overrides })] }, before)
    world.tables.workspaces = world.rows('workspaces').filter(row => row.id !== CLIENT)
    for (const row of world.rows('users')) row.deleted_at ??= null
    withServiceRole(world)
}

function subscription(id = 'sub_new', overrides: Record<string, unknown> = {}): Stripe.Subscription {
    return { id, customer: 'cus_new', status: 'trialing', trial_end: TRIAL_END, default_payment_method: 'pm_card', metadata: { kind: 'organization_subscription' }, cancel_at: null, cancel_at_period_end: false, items: { data: [{ id: 'si', quantity: 12, price: { id: PRICE }, current_period_end: TRIAL_END }] }, ...overrides } as unknown as Stripe.Subscription
}

function session(overrides: Partial<Stripe.Checkout.Session> = {}): Stripe.Checkout.Session {
    return {
        id: 'cs_new',
        created: Date.UTC(2026, 11, 31) / 1000,
        status: 'complete',
        payment_status: 'no_payment_required',
        subscription: 'sub_new',
        customer_details: { email: 'owner@nordlys.test' },
        metadata: { kind: 'organization_subscription', user_id: OWNER, name: 'Nordlys', slug: 'nordlys', workspaces: '12', terms_version: '2026-11-30', locale: 'fr', organization_id: NORDLYS, starts: 'true' },
        ...overrides,
    } as unknown as Stripe.Checkout.Session
}

beforeEach(() => {
    vi.clearAllMocks()
    process.env.STRIPE_PRICE_WHITE_LABEL_MONTHLY = PRICE
    mocks.stripe = fakeStripe()
    mocks.stripe.subscriptions.retrieve.mockImplementation(async (id: string) => subscription(id))
    mocks.stripe.paymentMethods.retrieve.mockResolvedValue({ id: 'pm_card', card: { fingerprint: 'fp_new' } })
    mocks.stripe.checkout.sessions.create.mockResolvedValue({ id: 'cs_new', client_secret: 'cs_new_secret' })
    open()
})

const checkout = (trial = true, client = GLOBEX, currency: Currency = 'usd') => createPlanCheckout(context(), { workspaces: 12, trial, currency, client })
const sent = () => mocks.stripe.checkout.sessions.create.mock.calls[0]![0]

describe('the checkout of the first client', () => {
    it('takes the card in the console, for the clients planned, and starts the plan of this organization', async () => {
        expect(await checkout()).toEqual({ clientSecret: 'cs_new_secret', sessionId: 'cs_new', adConversion: expect.objectContaining({ event: 'InitiateCheckout', value: whiteLabelMonthlyCents(12, 'usd') / 100 }) })
        expect(sent()).toMatchObject({
            mode: 'subscription',
            ui_mode: 'elements',
            line_items: [{ price: PRICE, quantity: 12 }],
            payment_method_collection: 'always',
            automatic_tax: { enabled: true },
            metadata: { kind: 'organization_subscription', user_id: OWNER, organization_id: NORDLYS, starts: 'true', workspaces: '12' },
            return_url: 'https://ai.nordlys.test/organization/workspaces/new?checkout={CHECKOUT_SESSION_ID}',
        })
        expect(sent().subscription_data).toMatchObject({ trial_period_days: 5 })
        for (const hosted of ['consent_collection', 'custom_text', 'success_url', 'cancel_url']) expect(sent()).not.toHaveProperty(hosted)
    })

    it('writes the client down before the card is taken', async () => {
        await checkout()
        expect(await readWaitingClient(world.client, NORDLYS)).toEqual({ client: GLOBEX, workspaces: 12, trialRefused: false })
        expect(clients()).toEqual([])
    })

    it('charges the first month today for a card that already had its trial', async () => {
        await checkout(false)
        expect(sent().subscription_data.trial_period_days).toBeUndefined()
    })

    it('sells the plan in the currency chosen', async () => {
        const { adConversion } = await checkout(true, GLOBEX, 'eur')
        expect(sent()).toMatchObject({ currency: 'eur' })
        expect(adConversion).toMatchObject({ currency: 'EUR', value: whiteLabelMonthlyCents(12, 'eur') / 100 })
    })

    it('closes the checkout left open before it opens another', async () => {
        await checkout()
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session({ status: 'open' }))
        await checkout()
        expect(mocks.stripe.checkout.sessions.expire).toHaveBeenCalledExactlyOnceWith('cs_new')
        expect(mocks.stripe.checkout.sessions.create).toHaveBeenCalledTimes(2)
    })

    it('opens no other checkout while one already paid starts the plan', async () => {
        await checkout()
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session({ subscription: subscription() }))
        await expect(checkout()).rejects.toMatchObject({ code: 'organizationPlanStarting' })
        expect(mocks.stripe.checkout.sessions.create).toHaveBeenCalledTimes(1)
    })

    it('opens another checkout after a trial its card refused', async () => {
        await checkout()
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session({ subscription: subscription('sub_new', { status: 'canceled', cancellation_details: { comment: 'organization_trial_card_reused' } }) }))
        await checkout(false)
        expect(mocks.stripe.checkout.sessions.create).toHaveBeenCalledTimes(2)
    })

    it('tells where the account came from, never where the workspace it has open came from', async () => {
        world.rows('workspaces').find(row => row.id === AGENCY_HOME)!.attribution = { first: { utm_source: 'youtube' }, last: { utm_source: 'google', gclid: 'g1' } }
        world.rows('workspaces').push({ id: 98, organization_id: null, attribution: { first: { utm_source: 'meta' }, last: { utm_source: 'meta' } } })
        world.rows('workspace_members').push(memberRow(OWNER, 98))
        await checkout()
        const source = { first_utm_source: 'youtube', last_utm_source: 'google', last_gclid: 'g1' }
        expect(sent().metadata).toMatchObject(source)
        expect(sent().subscription_data.metadata).toMatchObject(source)
    })

    it.each([
        ['a plan already running', { stripe_subscription_id: 'sub_old', subscription_status: 'active' }],
        ['an organization billed by hand', { billing: 'manual' }],
    ])('is refused for %s', async (_case, row) => {
        open(row)
        await expect(checkout()).rejects.toMatchObject({ code: 'organizationStillSubscribed' })
        expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    it.each([4, 101])('is refused for %i workspaces', async workspaces => {
        await expect(createPlanCheckout(context(), { workspaces, trial: true, currency: 'usd', client: GLOBEX })).rejects.toMatchObject({ code: 'organizationWorkspaceCount' })
    })

    it('says what would refuse the client before the card is taken', async () => {
        await expect(checkout(true, { ...GLOBEX, region: 'mars' })).rejects.toMatchObject({ code: 'regionUnknown' })
        mocks.fits.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'aiProfileNotFound' }))
        await expect(checkout(true, { ...GLOBEX, aiProfileId: '00000000-0000-4000-8000-00000000aaaa' })).rejects.toMatchObject({ code: 'aiProfileNotFound' })
        expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled()
        expect(world.rows('organization_checkout_starts') ?? []).toEqual([])
    })
})

describe('the card taken', () => {
    beforeEach(() => checkout())

    it('starts the trial and creates the client, with its first person invited', async () => {
        const delivered = await signup.deliverOrganizationCheckout(session())
        expect(organization()).toMatchObject({ stripe_subscription_id: 'sub_new', subscription_status: 'trialing', max_workspaces: 1, trial_card_fingerprint: 'fp_new', trial_ends_at: new Date(TRIAL_END * 1000).toISOString() })
        expect(clients()).toEqual([expect.objectContaining({ name: 'Globex', region: 'eu', locale: 'fr', external_id: 'rerun-first-client' })])
        expect(delivered).toMatchObject({ organizationId: NORDLYS, client: { state: 'created', name: 'Globex', workspaceId: clients()[0]!.id, invited: ['hank@globex.test'], inviteUrl: expect.stringContaining('http') } })
        expect(mocks.announce).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ organizationId: NORDLYS, trial: true }))
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'trialStarted', clientName: 'Globex', workspaces: 12, actionUrl: expect.stringContaining(`/organization/workspaces/${clients()[0]!.id}`) }))
        expect(await readWaitingClient(world.client, NORDLYS)).toBeNull()
    })

    it('makes one plan and one client when the webhook and the browser come together, then again', async () => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session())
        await Promise.all([signup.deliverOrganizationCheckout(session()), signup.readOrganizationCheckout('cs_new')])
        expect(await signup.readOrganizationCheckout('cs_new')).toMatchObject({ state: 'ready', client: { state: 'created', name: 'Globex' } })
        expect(clients()).toHaveLength(1)
        expect(mocks.stripe.subscriptions.cancel).not.toHaveBeenCalled()
        expect(mocks.announce).toHaveBeenCalledTimes(1)
        expect(mocks.sendEmail).toHaveBeenCalledTimes(1)
    })

    it('waits on a card its bank is still checking, then creates the client on the way back', async () => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValueOnce(session({ payment_status: 'unpaid' }))
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'pending' })
        expect(clients()).toEqual([])
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValueOnce(session())
        expect(await signup.readOrganizationCheckout('cs_new')).toMatchObject({ state: 'ready', client: { state: 'created' } })
    })

    it('keeps the client for another try when the card was refused', async () => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session({ status: 'open', payment_status: 'unpaid' }))
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'canceled', workspaces: 12 })
        expect(organization().stripe_subscription_id).toBeNull()
        expect(await readWaitingClient(world.client, NORDLYS)).toMatchObject({ client: { name: 'Globex' } })
    })

    it('starts nothing for a card that already had its trial, and keeps the client', async () => {
        world.rows('organizations').push(organizationRow({ id: 'other', slug: 'other', stripe_subscription_id: 'sub_other', trial_card_fingerprint: 'fp_new' }))
        mocks.stripe.subscriptions.cancel.mockResolvedValue(subscription('sub_new', { status: 'canceled', cancellation_details: { comment: 'organization_trial_card_reused' } }))
        expect(await signup.deliverOrganizationCheckout(session())).toBe('trialUsed')
        expect(organization().stripe_subscription_id).toBeNull()
        expect(clients()).toEqual([])
        expect(await readWaitingClient(world.client, NORDLYS)).toMatchObject({ client: { name: 'Globex' }, trialRefused: true })
        expect(mocks.announce).not.toHaveBeenCalled()
    })

    it('cancels a second checkout paid for the same plan', async () => {
        await signup.deliverOrganizationCheckout(session())
        await signup.deliverOrganizationCheckout(session({ id: 'cs_second', subscription: 'sub_second' }))
        expect(organization().stripe_subscription_id).toBe('sub_new')
        expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_second', { invoice_now: true, prorate: true }, { idempotencyKey: 'org-renewal-discarded:sub_second' })
        expect(clients()).toHaveLength(1)
    })

    it('gives back to its card a second checkout paid by another customer', async () => {
        await signup.deliverOrganizationCheckout(session())
        mocks.stripe.subscriptions.retrieve.mockImplementation(async (id: string) => subscription(id, { customer: 'cus_other', latest_invoice: 'in_other' }))
        mocks.stripe.invoices.retrieve.mockResolvedValue({ id: 'in_other', amount_paid: 24_000, post_payment_credit_notes_amount: 0 })
        await signup.deliverOrganizationCheckout(session({ id: 'cs_second', subscription: 'sub_second' }))
        expect(mocks.stripe.creditNotes.create).toHaveBeenCalledExactlyOnceWith({ invoice: 'in_other', amount: 24_000, refund_amount: 24_000, reason: 'duplicate' }, { idempotencyKey: 'org-duplicate-refunded:sub_second' })
        expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_second', { invoice_now: false, prorate: false }, { idempotencyKey: 'org-renewal-discarded:sub_second' })
        expect(organization().stripe_subscription_id).toBe('sub_new')
    })

    it('creates the client paid in this checkout, not the one another Admin filled in since', async () => {
        world.rows('organization_checkout_starts').push({ user_id: ADMIN, organization_id: NORDLYS, name: 'Nordlys', workspaces: 5, client: { ...GLOBEX, name: 'Initech' }, checkout_session_id: 'cs_other', trial_refused_at: null, started_at: new Date(Date.now() + 1000).toISOString() })
        await signup.deliverOrganizationCheckout(session())
        expect(clients()).toEqual([expect.objectContaining({ name: 'Globex' })])
    })

    it('stays pending while the other delivery is still making the client', async () => {
        await signup.deliverOrganizationCheckout(session())
        clients()[0]!.created_at = new Date().toISOString()
        world.rows('organization_checkout_starts')[0]!.client = GLOBEX
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session())
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'pending' })
        world.rows('organization_checkout_starts')[0]!.client = null
        expect(await signup.readOrganizationCheckout('cs_new')).toMatchObject({ state: 'ready', client: { state: 'created', name: 'Globex' } })
    })
})

describe('a client that could not be created', () => {
    it('leaves the plan started, waits in the console, and is created on the next try', async () => {
        let down = true
        open({}, (table, calls) => (down && table === 'workspaces' && calls.some(call => call.method === 'insert') ? { data: null, error: { message: 'down' } } : undefined))
        await checkout()
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(await signup.deliverOrganizationCheckout(session())).toMatchObject({ client: { state: 'failed', name: 'Globex' } })
        expect(organization()).toMatchObject({ stripe_subscription_id: 'sub_new' })
        logged.mockRestore()

        down = false
        expect(await createWaitingClient(context())).toMatchObject({ name: 'Globex', invited: ['hank@globex.test'] })
        expect(await createWaitingClient(context())).toMatchObject({ name: 'Globex' })
        expect(clients()).toHaveLength(1)
    })
})
