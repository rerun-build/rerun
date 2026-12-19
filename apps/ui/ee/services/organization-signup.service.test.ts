import type Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { whiteLabelMonthlyCents } from '@rerun/contracts'

import { CLIENT, NORDLYS, organizationRow, organizationWorld, OWNER, STRANGER, type OrganizationWorld } from '@/ee/test/organization-world'
import type { FakeStripe } from '@/ee/test/stripe-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    stripe: null as unknown as FakeStripe,
    identity: null as { id: string; email: string; is_anonymous: boolean } | null,
    announce: vi.fn(async () => {}),
    sendEmail: vi.fn(async () => ({ ok: true, id: 'email' })),
    restore: vi.fn(async () => {}),
    hostIcon: vi.fn(async (_supabase: unknown, folder: string) => `https://cdn.test/organization-icons/${folder}/icon.png`),
}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: async () => mocks.identity }))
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
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'fr' }))
vi.mock('@/lib/app-origin', () => ({ getAppOrigin: async () => 'https://app.test' }))
vi.mock('@/ee/services/billing-ad-conversions.service', () => ({ reportWhiteLabelTrialAdConversion: vi.fn() }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))
vi.mock('@rerun/cloud/organizations.server', () => ({
    announceNewOrganization: mocks.announce,
    archiveOrganizationMachine: vi.fn(async () => {}),
    restoreOrganizationMachine: mocks.restore,
    readOrganizationMachine: vi.fn(async () => null),
    readOrganizationMachines: vi.fn(async () => new Map()),
}))
vi.mock('@/ee/services/organization-settings.service', () => ({ hostIcon: mocks.hostIcon }))
vi.mock('@/trigger/sync-agent-activation', () => ({ requestAgentActivationSync: vi.fn(async () => {}) }))

const signup = await import('./organization-signup.service')
const { fakeStripe } = await import('@/ee/test/stripe-fake')

const PRICE = 'price_white_label'
let world: OrganizationWorld

function subscription(id = 'sub_new', quantity = 12): Stripe.Subscription {
    return { id, customer: 'cus_new', status: 'active', metadata: { kind: 'organization_subscription' }, cancel_at: null, cancel_at_period_end: false, items: { data: [{ id: 'si', quantity, price: { id: PRICE }, current_period_end: Date.UTC(2027, 0, 1) / 1000 }] } } as unknown as Stripe.Subscription
}

function session(overrides: Partial<Stripe.Checkout.Session> & { meta?: Record<string, string> } = {}): Stripe.Checkout.Session {
    const { meta = {}, ...rest } = overrides
    return {
        id: 'cs_new',
        created: Date.UTC(2026, 10, 30) / 1000,
        status: 'complete',
        payment_status: 'paid',
        subscription: 'sub_new',
        customer_details: { email: 'founder@studio.test' },
        metadata: { kind: 'organization_subscription', user_id: STRANGER, name: 'Studio Nova', slug: 'studio-nova', workspaces: '12', terms_version: '2026-11-30', locale: 'fr', ...meta },
        ...rest,
    } as unknown as Stripe.Checkout.Session
}

const opened = () => world.rows('organizations').find(row => row.stripe_subscription_id === 'sub_new')

beforeEach(() => {
    vi.clearAllMocks()
    process.env.STRIPE_PRICE_WHITE_LABEL_MONTHLY = PRICE
    mocks.stripe = fakeStripe()
    mocks.stripe.subscriptions.retrieve.mockImplementation(async (id: string) => subscription(id))
    mocks.identity = { id: STRANGER, email: 'founder@studio.test', is_anonymous: false }
    world = organizationWorld({ organizations: [organizationRow()] })
    for (const row of world.rows('users')) row.deleted_at ??= null
    withServiceRole(world)
})

describe('opening a paid organization', () => {
    it('writes it billed on Stripe, for the workspaces paid, with the account that paid as owner', async () => {
        expect(await signup.deliverOrganizationCheckout(session())).toEqual({ organizationId: opened()!.id, ownerUserId: STRANGER })
        expect(opened()).toMatchObject({ name: 'Studio Nova', slug: 'studio-nova', billing: 'stripe', max_workspaces: 12, stripe_customer_id: 'cus_new', subscription_status: 'active', terms_version: '2026-11-30', terms_accepted_at: '2026-11-30T00:00:00.000Z' })
        expect(world.rows('organization_members')).toContainEqual(expect.objectContaining({ organization_id: opened()!.id, user_id: STRANGER, role: 'owner' }))
        expect(mocks.announce).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Studio Nova', slug: 'studio-nova', workspaces: 12, ownerMissing: false }))
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'welcome', to: 'stranger@else.test', workspaces: 12, locale: 'fr' }))
    })

    it('opens it once, whoever delivers it first and however often', async () => {
        await Promise.all([signup.deliverOrganizationCheckout(session()), signup.deliverOrganizationCheckout(session())])
        await signup.deliverOrganizationCheckout(session())
        expect(world.rows('organizations').filter(row => row.stripe_subscription_id === 'sub_new')).toHaveLength(1)
        expect(mocks.announce).toHaveBeenCalledTimes(1)
    })

    it('wears the icon and colour picked before the payment', async () => {
        await signup.deliverOrganizationCheckout(session({ meta: { color: '#7c3aed', icon_url: 'https://cdn.test/organization-icons/start/u/icon.png' } }))
        expect(opened()).toMatchObject({ color: '#7c3aed', icon_url: 'https://cdn.test/organization-icons/start/u/icon.png' })
    })

    it('opens without a look when none was picked', async () => {
        await signup.deliverOrganizationCheckout(session())
        expect(opened()).toMatchObject({ color: null, icon_url: null })
    })

    it('takes the next free address when its own was taken meanwhile', async () => {
        await signup.deliverOrganizationCheckout(session({ meta: { slug: 'nordlys' } }))
        expect(opened()?.slug).toBe('nordlys-2')
    })

    it('waits for a session that is not paid', async () => {
        expect(await signup.deliverOrganizationCheckout(session({ payment_status: 'unpaid' }))).toBeNull()
        expect(opened()).toBeUndefined()
    })

    const ended = (overrides: Record<string, unknown> = {}) => {
        Object.assign(world.rows('organizations')[0]!, { status: 'suspended', suspended_by: 'billing', billing: 'stripe', stripe_subscription_id: 'sub_old', ended_at: '2026-11-01T00:00:00.000Z', deletion_notice_at: '2026-11-20T00:00:00.000Z', ...overrides })
        world.rows('workspaces').find(row => row.id === CLIENT)!.subscription_status = 'canceled'
    }
    const renewal = () => signup.deliverOrganizationCheckout(session({ meta: { organization_id: NORDLYS, user_id: OWNER } }))

    it('renews an ended organization in place and brings its workspaces back', async () => {
        ended()
        await renewal()
        expect(world.rows('organizations')[0]).toMatchObject({ status: 'active', suspended_by: null, stripe_subscription_id: 'sub_new', max_workspaces: 12, ended_at: null, deletion_notice_at: null })
        expect(world.rows('workspaces').find(row => row.id === CLIENT)?.subscription_status).toBe('active')
        expect(mocks.restore).toHaveBeenCalledWith(CLIENT)
        expect(mocks.announce).not.toHaveBeenCalled()
    })

    it('counts the paid renewal of a trial that ended unpaid as its first payment', async () => {
        ended({ trial_ends_at: '2026-10-25T00:00:00.000Z', trial_converted_at: null })
        await renewal()
        expect(world.rows('organizations')[0]).toMatchObject({ status: 'active', max_workspaces: 12, trial_converted_at: expect.any(String) })
    })

    it('puts the Pro apps accounts its workspaces were given back on the renewed subscription', async () => {
        ended()
        world.rows('workspace_apps').push({ workspace_id: CLIENT, app_slug: 'whatsapp', slots: 2, status: 'active' })
        await renewal()
        expect(mocks.stripe.subscriptions.update).toHaveBeenCalledWith('sub_new', { items: [{ price: 'price_whatsapp_slot', quantity: 2, metadata: { kind: 'organization_pro_app' } }], proration_behavior: 'none' }, undefined)
    })

    it('takes the renewal of an organization Rerun holds, and leaves it suspended', async () => {
        ended({ suspended_by: 'rerun' })
        await renewal()
        expect(world.rows('organizations')[0]).toMatchObject({ status: 'suspended', suspended_by: 'rerun', stripe_subscription_id: 'sub_new', ended_at: null })
        expect(world.rows('workspaces').find(row => row.id === CLIENT)?.subscription_status).toBe('canceled')
        expect(mocks.restore).not.toHaveBeenCalled()
    })

    it('cancels the subscription a renewal replaces, with its open invoices, and keeps the new one', async () => {
        ended({ stripe_customer_id: 'cus_old' })
        mocks.stripe.subscriptions.list.mockResolvedValue({ data: [{ id: 'sub_old', status: 'unpaid' }, { id: 'sub_new', status: 'active' }] })
        mocks.stripe.invoices.list.mockResolvedValue({ data: [{ id: 'in_old' }] })
        await renewal()
        expect(mocks.stripe.subscriptions.list).toHaveBeenCalledWith(expect.objectContaining({ customer: 'cus_old' }))
        expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_old', { invoice_now: false, prorate: false })
        expect(mocks.stripe.invoices.voidInvoice).toHaveBeenCalledExactlyOnceWith('in_old')
    })

    it('leaves the apps pack of the organization running, with its open invoice', async () => {
        ended({ stripe_customer_id: 'cus_old' })
        const pack = { id: 'sub_apps', status: 'past_due', metadata: { kind: 'organization_apps_pack' } }
        mocks.stripe.subscriptions.list.mockResolvedValue({ data: [{ id: 'sub_old', status: 'unpaid' }, pack, { id: 'sub_new', status: 'active' }] })
        mocks.stripe.invoices.list.mockResolvedValue({ data: [{ id: 'in_old', parent: { subscription_details: { subscription: 'sub_old' } } }, { id: 'in_apps', parent: { subscription_details: { subscription: 'sub_apps' } } }] })
        await renewal()
        expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_old', { invoice_now: false, prorate: false })
        expect(mocks.stripe.invoices.voidInvoice).toHaveBeenCalledExactlyOnceWith('in_old')
    })

    it('keeps a paid renewal even when the old subscription could not be cancelled', async () => {
        ended({ stripe_customer_id: 'cus_old' })
        mocks.stripe.subscriptions.list.mockRejectedValue(new Error('Stripe is down'))
        await renewal()
        expect(world.rows('organizations')[0]).toMatchObject({ status: 'active', stripe_subscription_id: 'sub_new' })
    })
})

describe('opening an organization on its free trial', () => {
    const TRIAL_END = Date.UTC(2026, 11, 19) / 1000
    const trialing = (id: string) => ({ ...subscription(id), status: 'trialing', trial_end: TRIAL_END, default_payment_method: 'pm_card' }) as unknown as Stripe.Subscription
    const trialSession = () => session({ payment_status: 'no_payment_required' })

    beforeEach(() => {
        mocks.stripe.subscriptions.retrieve.mockImplementation(async (id: string) => trialing(id))
        mocks.stripe.paymentMethods.retrieve.mockResolvedValue({ id: 'pm_card', card: { fingerprint: 'fp_new' } })
    })

    it('opens it with one workspace and remembers the card', async () => {
        expect(await signup.deliverOrganizationCheckout(trialSession())).toEqual({ organizationId: opened()!.id, ownerUserId: STRANGER })
        expect(opened()).toMatchObject({ max_workspaces: 1, subscription_status: 'trialing', trial_ends_at: new Date(TRIAL_END * 1000).toISOString(), trial_card_fingerprint: 'fp_new' })
        expect(mocks.announce).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ workspaces: 12, trial: true }))
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'trialStarted', workspaces: 12, amountLabel: expect.stringContaining('177'), trialDays: 5, locale: 'fr' }))
    })

    it('opens it once when the webhook and the browser deliver it together, and never takes it for a second trial', async () => {
        await Promise.all([signup.deliverOrganizationCheckout(trialSession()), signup.deliverOrganizationCheckout(trialSession())])
        expect(world.rows('organizations').filter(row => row.stripe_subscription_id === 'sub_new')).toHaveLength(1)
        expect(mocks.stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    const leftCheckout = () => world.rows('organization_checkout_starts').push({ user_id: STRANGER, name: 'Studio Nova', workspaces: 12, started_at: new Date().toISOString() })

    it('refuses a second trial on the same card, cancels it without charging, and says so on the way back', async () => {
        leftCheckout()
        Object.assign(world.rows('organizations')[0]!, { trial_card_fingerprint: 'fp_new', stripe_subscription_id: 'sub_old' })
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(trialSession())
        mocks.stripe.subscriptions.cancel.mockResolvedValue({ ...trialing('sub_new'), status: 'canceled', cancellation_details: { comment: 'organization_trial_card_reused' } })

        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'trialUsed', workspaces: 12 })
        expect(opened()).toBeUndefined()
        expect(mocks.stripe.subscriptions.cancel).toHaveBeenCalledExactlyOnceWith('sub_new', { cancellation_details: { comment: 'organization_trial_card_reused' } }, { idempotencyKey: 'org-trial-card-block:sub_new' })
        expect(mocks.announce).not.toHaveBeenCalled()
        // Its reminders would promise the trial the card already had.
        expect(world.rows('organization_checkout_starts')).toEqual([])
    })

    it('knows a refused trial again when the webhook delivers it after the browser', async () => {
        leftCheckout()
        mocks.stripe.subscriptions.retrieve.mockResolvedValue({ ...trialing('sub_new'), status: 'canceled', cancellation_details: { comment: 'organization_trial_card_reused' } })
        expect(await signup.deliverOrganizationCheckout(trialSession())).toBe('trialUsed')
        expect(mocks.stripe.subscriptions.cancel).not.toHaveBeenCalled()
        expect(opened()).toBeUndefined()
        expect(world.rows('organization_checkout_starts')).toEqual([])
    })

    it('lets the trial through when Stripe does not describe the card', async () => {
        mocks.stripe.paymentMethods.retrieve.mockRejectedValue(new Error('stripe down'))
        await signup.deliverOrganizationCheckout(trialSession())
        expect(opened()).toMatchObject({ subscription_status: 'trialing', trial_card_fingerprint: null })
    })

    it('opens nothing on a session that owes nothing without a trial', async () => {
        mocks.stripe.subscriptions.retrieve.mockImplementation(async (id: string) => subscription(id))
        expect(await signup.deliverOrganizationCheckout(trialSession())).toBeNull()
        expect(opened()).toBeUndefined()
    })
})

describe('the checkout', () => {
    beforeEach(() => mocks.stripe.checkout.sessions.create.mockResolvedValue({ id: 'cs_new', client_secret: 'cs_new_secret' }))

    it('renders the payment in the page, for the workspaces asked at the white label price, with the account in it', async () => {
        expect(await signup.createOrganizationCheckout({ name: ' Studio Nova ', workspaces: 12, trial: true, color: null, icon: null })).toEqual({ clientSecret: 'cs_new_secret', sessionId: 'cs_new', adConversion: { event: 'InitiateCheckout', eventId: 'chk_cs_new', value: whiteLabelMonthlyCents(12) / 100, currency: 'USD', contentIds: [expect.any(String)] } })
        const params = mocks.stripe.checkout.sessions.create.mock.calls[0]![0]
        expect(params).toMatchObject({
            mode: 'subscription',
            ui_mode: 'elements',
            customer_email: 'founder@studio.test',
            line_items: [{ price: PRICE, quantity: 12 }],
            billing_address_collection: 'required',
            automatic_tax: { enabled: true },
            tax_id_collection: { enabled: true },
            metadata: { kind: 'organization_subscription', user_id: STRANGER, name: 'Studio Nova', slug: 'studio-nova', workspaces: '12', locale: 'fr' },
            return_url: 'https://app.test/organization/start/done?session_id={CHECKOUT_SESSION_ID}',
        })
        // Stripe's own terms box names the button for a binding order: the page asks instead.
        for (const hosted of ['consent_collection', 'custom_text', 'success_url', 'cancel_url']) expect(params).not.toHaveProperty(hosted)
        expect(params.subscription_data).toMatchObject({ metadata: { kind: 'organization_subscription' }, trial_period_days: 5 })
        expect(params.payment_method_collection).toBe('always')
    })

    it('remembers when the account opened it, with the name and the workspaces, for its reminders', async () => {
        await signup.createOrganizationCheckout({ name: ' Studio Nova ', workspaces: 12, trial: true, color: null, icon: null })
        expect(world.rows('organization_checkout_starts')).toEqual([{ id: expect.anything(), user_id: STRANGER, name: 'Studio Nova', workspaces: 12, started_at: expect.any(String) }])
    })

    it('remembers no checkout without a trial: both reminders promise one', async () => {
        await signup.createOrganizationCheckout({ name: 'Studio Nova', workspaces: 12, trial: false, color: null, icon: null })
        expect(world.rows('organization_checkout_starts')).toEqual([])
    })

    it('still opens the payment when its start cannot be recorded', async () => {
        world = organizationWorld({ organizations: [organizationRow()] }, table => (table === 'organization_checkout_starts' ? { data: null, error: { message: 'down' } } : undefined))
        for (const row of world.rows('users')) row.deleted_at ??= null
        withServiceRole(world)
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

        await expect(signup.createOrganizationCheckout({ name: 'Studio Nova', workspaces: 12, trial: true, color: null, icon: null })).resolves.toMatchObject({ clientSecret: 'cs_new_secret' })
        expect(logged).toHaveBeenCalledWith(expect.stringContaining('not recorded'), STRANGER, { message: 'down' })
        logged.mockRestore()
    })

    it('hosts the icon picked under the account before Stripe, and carries it with the colour', async () => {
        const icon = new File(['png'], 'logo.png', { type: 'image/png' })
        await signup.createOrganizationCheckout({ name: 'Studio Nova', workspaces: 12, trial: true, color: '#7C3AED', icon })
        expect(mocks.hostIcon).toHaveBeenCalledExactlyOnceWith(expect.anything(), `start/${STRANGER}`, icon)
        const { metadata } = mocks.stripe.checkout.sessions.create.mock.calls[0]![0]
        expect(metadata).toMatchObject({ color: '#7c3aed', icon_url: `https://cdn.test/organization-icons/start/${STRANGER}/icon.png` })
    })

    it('opens no session when the icon is refused', async () => {
        mocks.hostIcon.mockRejectedValueOnce(Object.assign(new Error('not square'), { code: 'brandIconNotSquare' }))
        await expect(signup.createOrganizationCheckout({ name: 'Studio Nova', workspaces: 12, trial: true, color: null, icon: new File(['x'], 'x.png', { type: 'image/png' }) })).rejects.toMatchObject({ code: 'brandIconNotSquare' })
        expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    it('bills the first month today for an account whose card already had its trial', async () => {
        await signup.createOrganizationCheckout({ name: 'Studio Nova', workspaces: 12, trial: false, color: null, icon: null })
        const params = mocks.stripe.checkout.sessions.create.mock.calls[0]![0]
        expect(params.subscription_data.trial_period_days).toBeUndefined()
    })

    it.each([
        [{ name: 'Studio', workspaces: 4, trial: true, color: null, icon: null }, 'organizationWorkspaceCount'],
        [{ name: 'Studio', workspaces: 61, trial: true, color: null, icon: null }, 'organizationWorkspaceCount'],
        [{ name: '', workspaces: 5, trial: true, color: null, icon: null }, 'organizationNameInvalid'],
        [{ name: 'A <b>', workspaces: 5, trial: true, color: null, icon: null }, 'organizationNameInvalid'],
    ])('refuses %j', async (start, code) => {
        await expect(signup.createOrganizationCheckout(start)).rejects.toMatchObject({ code })
        expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    it('sends an account that already owns an organization to its console', async () => {
        mocks.identity = { id: OWNER, email: 'owner@nordlys.test', is_anonymous: false }
        await expect(signup.createOrganizationCheckout({ name: 'Second', workspaces: 5, trial: true, color: null, icon: null })).rejects.toMatchObject({ code: 'organizationAlreadyOwned' })
    })

    it('needs a real account', async () => {
        mocks.identity = { id: STRANGER, email: '', is_anonymous: true }
        await expect(signup.createOrganizationCheckout({ name: 'Studio', workspaces: 5, trial: true, color: null, icon: null })).rejects.toMatchObject({ code: 'notAuthenticated' })
    })
})

describe('the terms ticked on the page', () => {
    it('lands on the open session of the account, and is what the organization keeps', async () => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session({ status: 'open', payment_status: 'unpaid' }))
        await signup.acceptOrganizationTerms('cs_new')
        expect(mocks.stripe.checkout.sessions.update).toHaveBeenCalledExactlyOnceWith('cs_new', { metadata: { terms_accepted_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) } })

        await signup.deliverOrganizationCheckout(session({ meta: { terms_accepted_at: '2026-12-17T10:00:00.000Z' } }))
        expect(opened()).toMatchObject({ terms_accepted_at: '2026-12-17T10:00:00.000Z' })
    })

    it.each([
        ['another account', session({ status: 'open', meta: { user_id: OWNER } }), 'organizationCheckoutNotFound'],
        ['a closed session', session(), 'checkoutClosed'],
    ])('refuses %s', async (_case, found, code) => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(found)
        await expect(signup.acceptOrganizationTerms('cs_new')).rejects.toMatchObject({ code })
        expect(mocks.stripe.checkout.sessions.update).not.toHaveBeenCalled()
    })
})

describe('the return from Checkout', () => {
    it('opens the organization itself, without waiting for the webhook', async () => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session())
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'ready' })
        expect(opened()).toBeDefined()
    })

    it('waits on a payment still under way, and says one left open or expired was canceled', async () => {
        mocks.stripe.checkout.sessions.retrieve
            .mockResolvedValueOnce(session({ status: 'complete', payment_status: 'unpaid' }))
            .mockResolvedValueOnce(session({ status: 'open', payment_status: 'unpaid' }))
            .mockResolvedValueOnce(session({ status: 'expired', payment_status: 'unpaid' }))
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'pending' })
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'canceled', workspaces: 12 })
        expect(await signup.readOrganizationCheckout('cs_new')).toEqual({ state: 'canceled', workspaces: 12 })
    })

    it('answers the session of another account like one that does not exist', async () => {
        mocks.stripe.checkout.sessions.retrieve.mockResolvedValue(session({ meta: { user_id: OWNER } }))
        await expect(signup.readOrganizationCheckout('cs_new')).rejects.toMatchObject({ code: 'organizationCheckoutNotFound' })
        expect(opened()).toBeUndefined()
    })
})

describe('the address', () => {
    beforeEach(() => mocks.stripe.checkout.sessions.create.mockResolvedValue({ id: 'cs_new', client_secret: 'cs_new_secret' }))
    const slugSent = () => mocks.stripe.checkout.sessions.create.mock.calls.at(-1)![0].metadata.slug

    it.each([
        ['Studio Nova', 'studio-nova'],
        ['Nordlys', 'nordlys'],
    ])('comes from the name, made free by the delivery only: %s gets %s', async (name, slug) => {
        await signup.createOrganizationCheckout({ name, workspaces: 5, trial: true, color: null, icon: null })
        expect(slugSent()).toBe(slug)
    })

    it.each(['PayPal Agency', 'Support', 'AB', '株式会社'])('is made up for a name that gives none: %s', async name => {
        await signup.createOrganizationCheckout({ name, workspaces: 5, trial: true, color: null, icon: null })
        expect(slugSent()).toMatch(/^org-[a-f0-9]{6}$/)
    })
})

