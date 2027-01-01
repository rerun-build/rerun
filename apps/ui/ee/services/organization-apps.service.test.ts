import type Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { NORDLYS, organizationContext, organizationRow, organizationWorld, type OrganizationWorld } from '@/ee/test/organization-world'
import type { FakeStripe } from '@/ee/test/stripe-fake'
import { withRequest } from '@/test/request'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    stripe: null as unknown as FakeStripe,
    invoiceSubscription: null as Stripe.Subscription | null,
    sendEmail: vi.fn(async () => ({ ok: true, id: 'email' })),
    announce: vi.fn(async () => {}),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<object>()),
    get stripe() {
        return mocks.stripe
    },
    subscriptionOfInvoice: async () => mocks.invoiceSubscription,
}))
vi.mock('next/headers', () => import('@/test/request'))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationBillingEmail: mocks.sendEmail }))
vi.mock('@/lib/email/recipient', async () => {
    const { EMAILS } = await import('@/ee/test/organization-world')
    return { loadEmailRecipient: async (_supabase: unknown, userId: string) => (EMAILS[userId] ? { email: EMAILS[userId] } : null) }
})
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'en', requestTimeZone: async () => undefined }))
vi.mock('@rerun/cloud/organizations.server', () => ({ announceAppsPack: mocks.announce }))
vi.mock('@rerun/cloud/apps-setup', () => ({
    APPS_SETUP_EMAIL: 'apps@rerun.test',
    appsSetupHref: (slug: string) => (slug ? `/guide/${slug}` : '/guide'),
    APPS_SETUP_STEPS: [
        { id: 'duns', owner: 'you', platforms: ['ios', 'android', 'mac', 'windows', 'linux'], guide: '' },
        { id: 'google', owner: 'you', platforms: ['android'], guide: 'android' },
        { id: 'azure', owner: 'you', platforms: ['windows'], guide: 'desktop' },
        { id: 'build', owner: 'us', platforms: ['ios', 'android', 'mac', 'windows', 'linux'], guide: null },
    ],
}))

const apps = await import('./organization-apps.service')
const { fakeStripe } = await import('@/ee/test/stripe-fake')

const PERIOD_END = Date.UTC(2027, 11, 16) / 1000

let world: OrganizationWorld

function open(overrides: Record<string, unknown> = {}, organizationApps: Record<string, unknown>[] = []) {
    world = organizationWorld({ organizations: [organizationRow(overrides)], organization_apps: organizationApps }, table => {
        if (table === 'rpc:organization_app_usage') return { data: [{ installs: 38, active_7d: 21 }] }
    })
    withServiceRole(world)
}

const organization = () => world.rows('organizations').find(row => row.id === NORDLYS)!

function subscription(overrides: Partial<Stripe.Subscription> = {}): Stripe.Subscription {
    return {
        id: 'sub_apps',
        status: 'active',
        metadata: { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'mobile', user_id: 'owner' },
        items: { data: [{ id: 'si_apps', quantity: 1, price: { id: 'price_apps_mobile' }, current_period_end: PERIOD_END }] },
        ...overrides,
    } as unknown as Stripe.Subscription
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_APPS_MOBILE', 'price_apps_mobile')
    vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_APPS_PACK', 'price_apps_pack')
    vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_APPS_DESKTOP_MONTHLY', 'price_apps_desktop_monthly')
    vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_APPS_DESKTOP_SETUP', 'price_apps_desktop_setup')
    mocks.stripe = fakeStripe()
    withRequest({ headers: { host: 'console.nordlys.test', 'x-forwarded-proto': 'https' } })
    mocks.invoiceSubscription = null
})

describe('the Apps tab', () => {
    it('sells the pack until it is bought, by hand to an agency billed by hand', async () => {
        open({ billing: 'stripe' })
        expect(await apps.loadOrganizationApps(organizationContext(world))).toEqual({ kind: 'offer', manual: false })
        open()
        expect(await apps.loadOrganizationApps(organizationContext(world))).toEqual({ kind: 'offer', manual: true })
    })

    it('shows the steps of the apps bought, the agency’s apps and who opened them', async () => {
        open({ apps_pack: 'mobile', apps_pack_period_end: '2027-12-16T00:00:00.000Z', apps_setup: { duns: '2026-12-10T10:00:00.000Z', azure: '2026-12-10T10:00:00.000Z', junk: 3 } }, [
            { organization_id: NORDLYS, platform: 'android', status: 'live', version: '1.0.0', url: 'https://play.google.com/store/apps/details?id=no.nordlys', updated_at: '2026-12-16' },
            { organization_id: NORDLYS, platform: 'mac', status: 'live', version: '1.0.0', url: 'https://nordlys.test/mac', updated_at: '2026-12-16' },
        ])
        const state = await apps.loadOrganizationApps(organizationContext(world))
        expect(state).toEqual({
            kind: 'owned',
            pack: 'mobile',
            renewsAt: '2027-12-16T00:00:00.000Z',
            endsAt: null,
            steps: [
                { id: 'duns', owner: 'you', platforms: ['ios', 'android', 'mac', 'windows', 'linux'], doneAt: '2026-12-10T10:00:00.000Z', guideUrl: expect.stringMatching(/\/guide$/) },
                { id: 'google', owner: 'you', platforms: ['android'], doneAt: null, guideUrl: expect.stringMatching(/\/guide\/android$/) },
                { id: 'build', owner: 'us', platforms: ['ios', 'android', 'mac', 'windows', 'linux'], doneAt: null, guideUrl: null },
            ],
            apps: [
                { platform: 'ios', status: 'preparing', version: null, url: null },
                { platform: 'android', status: 'live', version: '1.0.0', url: 'https://play.google.com/store/apps/details?id=no.nordlys' },
            ],
            usage: { installs: 38, active7d: 21 },
            setupEmail: 'apps@rerun.test',
        })
    })

    it('counts nobody for desktop apps alone', async () => {
        open({ apps_pack: 'desktop' })
        const state = await apps.loadOrganizationApps(organizationContext(world))
        expect(state.kind === 'owned' && state.usage).toEqual({ installs: 0, active7d: 0 })
        expect(world.chains.some(chain => chain[0].table === 'rpc:organization_app_usage')).toBe(false)
    })
})

describe('buying the pack', () => {
    it('opens a yearly Checkout on the organization’s customer, back to the Apps tab', async () => {
        open({ billing: 'stripe', stripe_customer_id: 'cus_nordlys', stripe_subscription_id: 'sub_plan' })
        mocks.stripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout.stripe.test/s' })
        expect(await apps.createAppsPackCheckout(organizationContext(world), 'pack', 'yearly')).toEqual({ url: 'https://checkout.stripe.test/s' })
        const session = mocks.stripe.checkout.sessions.create.mock.calls[0]![0]
        expect(session).toMatchObject({
            mode: 'subscription',
            customer: 'cus_nordlys',
            line_items: [{ price: 'price_apps_pack', quantity: 1 }],
            metadata: { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'pack', interval: 'yearly' },
            subscription_data: { metadata: { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'pack', interval: 'yearly' } },
            success_url: 'https://console.nordlys.test/organization/apps?apps=success',
            cancel_url: 'https://console.nordlys.test/organization/apps',
        })
        expect(session.custom_text.terms_of_service_acceptance.message).toContain('renews every year')
    })

    it('opens a monthly Checkout with the setup billed once and the commitment agreed to', async () => {
        open({ billing: 'stripe', stripe_customer_id: 'cus_nordlys', stripe_subscription_id: 'sub_plan' })
        mocks.stripe.checkout.sessions.create.mockResolvedValue({ url: 'https://checkout.stripe.test/s' })
        await apps.createAppsPackCheckout(organizationContext(world), 'desktop', 'monthly')
        const session = mocks.stripe.checkout.sessions.create.mock.calls[0]![0]
        expect(session).toMatchObject({
            mode: 'subscription',
            line_items: [
                { price: 'price_apps_desktop_monthly', quantity: 1 },
                { price: 'price_apps_desktop_setup', quantity: 1 },
            ],
            subscription_data: { metadata: { pack: 'desktop', interval: 'monthly' } },
        })
        expect(session.custom_text.terms_of_service_acceptance.message).toContain('12-month commitment')
    })

    it('is refused to an agency billed by hand, a pack already held and an unknown pack', async () => {
        open()
        await expect(apps.createAppsPackCheckout(organizationContext(world), 'pack', 'yearly')).rejects.toMatchObject({ code: 'organizationBillingManual' })
        open({ billing: 'stripe', stripe_customer_id: 'cus_nordlys', stripe_subscription_id: 'sub_plan', apps_pack: 'mobile' })
        await expect(apps.createAppsPackCheckout(organizationContext(world), 'pack', 'yearly')).rejects.toMatchObject({ code: 'organizationAppsPackOwned' })
        await expect(apps.createAppsPackCheckout(organizationContext(world), 'tablet', 'yearly')).rejects.toMatchObject({ code: 'invalidRequest' })
        await expect(apps.createAppsPackCheckout(organizationContext(world), 'pack', 'weekly')).rejects.toMatchObject({ code: 'invalidRequest' })
        open({ billing: 'stripe', stripe_customer_id: 'cus_nordlys', stripe_subscription_id: 'sub_plan', apps_pack_subscription_id: 'sub_apps' })
        await expect(apps.createAppsPackCheckout(organizationContext(world), 'pack', 'yearly')).rejects.toMatchObject({ code: 'organizationStillSubscribed' })
        open({ billing: 'stripe' })
        await expect(apps.createAppsPackCheckout(organizationContext(world), 'pack', 'yearly')).rejects.toMatchObject({ code: 'organizationPlanNotStarted' })
        expect(mocks.stripe.checkout.sessions.create).not.toHaveBeenCalled()
    })

    it('tells the team when an agency billed by hand asks for it, never for one that pays on Stripe', async () => {
        open()
        await apps.requestAppsPack(organizationContext(world), 'mobile', 'monthly')
        expect(mocks.announce).toHaveBeenCalledWith({ organizationId: NORDLYS, name: 'Nordlys', pack: 'mobile', interval: 'monthly', email: 'owner@nordlys.test', paid: false })

        mocks.announce.mockClear()
        open({ billing: 'stripe' })
        await expect(apps.requestAppsPack(organizationContext(world), 'mobile', 'monthly')).rejects.toMatchObject({ code: 'invalidRequest' })
        expect(mocks.announce).not.toHaveBeenCalled()
    })
})

describe('the pack’s subscription', () => {
    it('is taken on by its checkout: the organization gets the pack, its owners the guide, once', async () => {
        open({ billing: 'stripe' })
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription())
        const session = { subscription: 'sub_apps', customer_details: { email: 'owner@nordlys.test' } } as unknown as Stripe.Checkout.Session

        await apps.deliverAppsPackCheckout(session)
        expect(organization()).toMatchObject({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps', apps_pack_period_end: new Date(PERIOD_END * 1000).toISOString() })
        expect(mocks.sendEmail).toHaveBeenCalledOnce()
        expect(mocks.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ kind: 'appsPack', to: 'owner@nordlys.test', actionUrl: expect.stringMatching(/\/guide$/) }))
        expect(mocks.announce).toHaveBeenCalledWith(expect.objectContaining({ paid: true, pack: 'mobile', interval: 'yearly' }))

        await apps.deliverAppsPackCheckout(session)
        expect(mocks.sendEmail).toHaveBeenCalledOnce()
    })

    it('keeps the subscription it holds when a second checkout is paid, and tells the team', async () => {
        open({ billing: 'stripe', apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ id: 'sub_twice' }))
        await apps.deliverAppsPackCheckout({ subscription: 'sub_twice', customer_details: { email: 'owner@nordlys.test' } } as unknown as Stripe.Checkout.Session)
        expect(organization()).toMatchObject({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        expect(mocks.announce).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ duplicateOf: 'sub_apps', subscriptionId: 'sub_twice' }))
        expect(mocks.sendEmail).not.toHaveBeenCalled()
    })

    it('says the day a cancelled pack ends instead of its renewal, until it is taken back', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        await apps.applyAppsPackSubscription(subscription({ cancel_at_period_end: true }))
        const end = new Date(PERIOD_END * 1000).toISOString()
        expect(organization()).toMatchObject({ apps_pack: 'mobile', apps_pack_cancel_at: end })
        expect(await apps.loadOrganizationApps(organizationContext(world))).toMatchObject({ renewsAt: null, endsAt: end })

        await apps.applyAppsPackSubscription(subscription({ cancel_at_period_end: false }))
        expect(await apps.loadOrganizationApps(organizationContext(world))).toMatchObject({ renewsAt: end, endsAt: null })
    })

    it('holds a monthly pack cancelled during its commitment until the commitment ends', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        const anchor = Date.UTC(2027, 0, 31) / 1000
        const commitmentEnd = Date.UTC(2028, 0, 31) / 1000
        const monthly = { metadata: { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'mobile', interval: 'monthly', user_id: 'owner' }, billing_cycle_anchor: anchor }
        const cancelled = subscription({ ...monthly, cancel_at_period_end: true })
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(cancelled)
        mocks.stripe.subscriptions.update.mockResolvedValue(subscription({ ...monthly, cancel_at: commitmentEnd }))

        await apps.applyAppsPackSubscription(cancelled)
        expect(mocks.stripe.subscriptions.retrieve).toHaveBeenCalledExactlyOnceWith('sub_apps')
        expect(mocks.stripe.subscriptions.update).toHaveBeenCalledExactlyOnceWith('sub_apps', { cancel_at: commitmentEnd, proration_behavior: 'none' })
        expect(organization()).toMatchObject({ apps_pack: 'mobile', apps_pack_cancel_at: new Date(commitmentEnd * 1000).toISOString() })

        mocks.stripe.subscriptions.retrieve.mockClear()
        mocks.stripe.subscriptions.update.mockClear()
        await apps.applyAppsPackSubscription(subscription({ ...monthly, cancel_at: commitmentEnd }))
        await apps.applyAppsPackSubscription(subscription({ ...monthly, cancel_at: commitmentEnd + 31 * 86_400 }))
        expect(mocks.stripe.subscriptions.retrieve).not.toHaveBeenCalled()
        expect(mocks.stripe.subscriptions.update).not.toHaveBeenCalled()
        expect(organization()).toMatchObject({ apps_pack_cancel_at: new Date((commitmentEnd + 31 * 86_400) * 1000).toISOString() })
    })

    it('leaves alone a monthly pack kept again before its cancellation’s event lands', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        const monthly = { metadata: { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'mobile', interval: 'monthly', user_id: 'owner' }, billing_cycle_anchor: Date.UTC(2027, 0, 31) / 1000 }
        mocks.stripe.subscriptions.retrieve.mockResolvedValue(subscription(monthly))

        await apps.applyAppsPackSubscription(subscription({ ...monthly, cancel_at_period_end: true }))
        expect(mocks.stripe.subscriptions.update).not.toHaveBeenCalled()
        expect(organization()).toMatchObject({ apps_pack: 'mobile', apps_pack_cancel_at: null })
    })

    it('never holds a yearly pack, nor one bought before the monthly existed', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        await apps.applyAppsPackSubscription(subscription({ cancel_at_period_end: true, billing_cycle_anchor: Date.UTC(2027, 0, 31) / 1000 }))
        expect(mocks.stripe.subscriptions.retrieve).not.toHaveBeenCalled()
        expect(mocks.stripe.subscriptions.update).not.toHaveBeenCalled()
        expect(organization()).toMatchObject({ apps_pack_cancel_at: new Date(PERIOD_END * 1000).toISOString() })
    })

    it('is followed by the organization holding it, and ends its pack, keeping what was done', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps', apps_setup: { duns: '2026-12-10T10:00:00.000Z' } })
        await apps.applyAppsPackSubscription(subscription({ metadata: { kind: 'organization_apps_pack', organization_id: NORDLYS, pack: 'pack', user_id: '' } }))
        expect(organization()).toMatchObject({ apps_pack: 'pack', apps_pack_period_end: new Date(PERIOD_END * 1000).toISOString() })

        await apps.endAppsPackSubscription(subscription())
        expect(organization()).toMatchObject({ apps_pack: null, apps_pack_subscription_id: null, apps_pack_period_end: null, apps_setup: { duns: '2026-12-10T10:00:00.000Z' } })
    })

    it('loses its pack while unpaid, and gets it back once the invoice is paid', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        await apps.applyAppsPackSubscription(subscription({ status: 'unpaid' }))
        expect(organization()).toMatchObject({ apps_pack: null, apps_pack_subscription_id: 'sub_apps', apps_pack_period_end: null })

        await apps.applyAppsPackSubscription(subscription())
        expect(organization()).toMatchObject({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps', apps_pack_period_end: new Date(PERIOD_END * 1000).toISOString() })
    })

    it('never adopts a subscription from another event than its checkout', async () => {
        open()
        await apps.applyAppsPackSubscription(subscription())
        expect(organization()).toMatchObject({ apps_pack: null, apps_pack_subscription_id: null })
    })

    it('keeps its invoices away from the plan’s steps, and leaves every other one to them', async () => {
        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        const invoice = {} as Stripe.Invoice
        expect(await apps.recordAppsPackInvoice(invoice)).toBe(false)
        mocks.invoiceSubscription = subscription({ metadata: { kind: 'organization_subscription' } })
        expect(await apps.recordAppsPackInvoice(invoice)).toBe(false)
        mocks.invoiceSubscription = subscription({ status: 'canceled' })
        expect(await apps.recordAppsPackInvoice(invoice)).toBe(true)
        expect(organization()).toMatchObject({ apps_pack: null })
    })
})

describe('the admin', () => {
    it('turns the pack on by hand, never over a subscription', async () => {
        open()
        await apps.setAppsPack(world.client, NORDLYS, 'pack', '2027-12-16')
        expect(organization()).toMatchObject({ apps_pack: 'pack', apps_pack_period_end: '2027-12-16' })
        await apps.setAppsPack(world.client, NORDLYS, null, '2027-12-16')
        expect(organization()).toMatchObject({ apps_pack: null, apps_pack_period_end: null })

        open({ apps_pack: 'mobile', apps_pack_subscription_id: 'sub_apps' })
        await expect(apps.setAppsPack(world.client, NORDLYS, null, null)).rejects.toMatchObject({ code: 'invalidRequest' })
    })

    it('ticks a step and takes it back', async () => {
        open({ apps_pack: 'mobile' })
        await apps.setAppsSetupStep(world.client, NORDLYS, 'google', true)
        expect(organization().apps_setup).toEqual({ google: expect.any(String) })
        await apps.setAppsSetupStep(world.client, NORDLYS, 'google', false)
        expect(organization().apps_setup).toEqual({})
    })

    it('writes where an app stands', async () => {
        open({ apps_pack: 'mobile' })
        await apps.saveOrganizationApp(world.client, NORDLYS, { platform: 'ios', status: 'live', version: '1.2.0', url: 'https://apps.apple.com/app/nordlys' })
        expect(world.rows('organization_apps')).toEqual([expect.objectContaining({ organization_id: NORDLYS, platform: 'ios', status: 'live', version: '1.2.0', url: 'https://apps.apple.com/app/nordlys' })])
    })
})
