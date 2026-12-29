import { TRIAL_ACTIVE_AGENTS, storeProduct } from '@rerun/contracts'
// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { DAY, NOW, adminOf, m, purchases, resetStoreMocks, row, useStoreDb, workspace } from './store-billing.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { signAppleJws, unsignedXcodeJws } from '@/ee/test/apple-signing'
import { TEST_ACCOUNT_TOKEN, appleConsumableTransaction, appleOption, appleTransaction } from '@/ee/test/apple-payloads'
import { TEST_GOOGLE_ACCOUNT_TOKEN, googlePaidPurchase, googleProduct, googlePurchase } from '@/ee/test/google-payloads'
import { recordStorePurchase } from './purchase'
import { getStoreBilling } from './view'

const at = (ms: number) => new Date(ms).toISOString()
const apple = (transaction: object) => ({ store: 'apple' as const, jws: signAppleJws(transaction) })
const google = (productId: string, purchaseToken = 'token-1') => ({ store: 'google' as const, purchaseToken, productId })
const record = (id: number, request: Parameters<typeof recordStorePurchase>[1]) => recordStorePurchase(adminOf(id), request, NOW)

const mine = (overrides: Record<string, unknown> = {}) => workspace(1, { store_account_token: TEST_ACCOUNT_TOKEN, ...overrides })
const onStripe = { billing_provider: 'stripe', stripe_subscription_id: 'sub_1', subscription_status: 'active' }
const onApple = { billing_provider: 'apple', store_subscription_id: '2000000001', store_product_id: 'rerun.pro.monthly', subscription_status: 'active', current_period_end: at(NOW.getTime() + 20 * DAY) }

beforeEach(resetStoreMocks)

describe('recordStorePurchase · the plan', () => {
    it('opens the free days on the workspace whose token the purchase carries, and everything after', async () => {
        useStoreDb(mine())
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: true, productId: 'rerun.pro.monthly', kind: 'plan' })
        expect(row(1)).toMatchObject({
            billing_provider: 'apple',
            store_subscription_id: '2000000001',
            store_product_id: 'rerun.pro.monthly',
            store_environment: 'Sandbox',
            subscription_status: 'trialing',
            trial_ends_at: at(NOW.getTime() + 3 * DAY),
            max_agents: TRIAL_ACTIVE_AGENTS,
            pause_starts_at: null,
            machine_size: 'small',
        })
        expect(m.reportStoreSubscriptionTransition).toHaveBeenCalledWith(expect.objectContaining({ status: 'trialing' }), 1, null, false)
        expect(m.syncWorkspaceAppSlots).toHaveBeenCalledWith(expect.anything(), 1, expect.objectContaining({ linkedin_slot: 0 }), { periodAdvanced: true })
        expect(m.applyMachineSize).toHaveBeenCalledWith(1)
        expect(m.sendTrialStartedReceipt).toHaveBeenCalledWith(expect.anything(), 1, at(NOW.getTime() + 3 * DAY), 3, true)
        expect(m.markPaymentMethodAdded).toHaveBeenCalledWith(1)
        expect(m.requestBoxRestore).toHaveBeenCalledWith(1)
    })

    it('never takes a second payer: a Stripe plan in force, or the other store', async () => {
        useStoreDb(mine(onStripe))
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: false, reason: 'billed_on_web' })
        useStoreDb(mine({ billing_provider: 'google', store_subscription_id: 'token-0', subscription_status: 'active' }))
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: false, reason: 'other_store' })
        expect(m.syncWorkspaceAppSlots).not.toHaveBeenCalled()
    })

    it.each([
        ['an organization', { organization_id: 'org-1' }],
        ['a lifetime plan', { plan: 'lifetime' }],
        ['a sandbox', { is_sandbox: true }],
    ])('sells no plan to %s', async (_label, overrides) => {
        useStoreDb(mine(overrides))
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: false, reason: 'not_sold' })
    })

    it('gives a purchase made with another workspace token to that workspace', async () => {
        useStoreDb(workspace(1), mine({ id: 2 }))
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: false, reason: 'linked_elsewhere' })
        expect(row(2).subscription_status).toBe('trialing')
        expect(row(1).subscription_status).toBeNull()
    })

    it('turns a purchase made with another workspace token away when that workspace pays elsewhere', async () => {
        useStoreDb(workspace(1), mine({ id: 2, ...onStripe }))
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: false, reason: 'billed_on_web' })
        expect(row(2).billing_provider).toBe('stripe')
    })

    it('opens the plan bought again from another workspace, not on the one where it lapsed', async () => {
        const lapsed = { billing_provider: 'apple', store_subscription_id: '2000000001', subscription_status: 'canceled', current_period_end: at(NOW.getTime() - 30 * DAY), trial_ends_at: at(NOW.getTime() - 60 * DAY) }
        useStoreDb(workspace(3, lapsed), mine())
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: true, productId: 'rerun.pro.monthly', kind: 'plan' })
        expect(row(1)).toMatchObject({ billing_provider: 'apple', store_subscription_id: '2000000001' })
        expect(row(3)).toMatchObject({ store_subscription_id: null, subscription_status: 'canceled' })
    })

    it('leaves a workspace whose billing retry still runs as it is when Restore sends its lapsed transaction', async () => {
        useStoreDb(mine({ ...onApple, subscription_status: 'past_due' }))
        const lapsed = appleTransaction({ expiresDate: NOW.getTime() - DAY }, NOW.getTime() - 30 * DAY)
        expect(await recordStorePurchase(adminOf(1), { ...apple(lapsed), restore: true }, NOW)).toEqual({ ok: false, reason: 'expired' })
        expect(row(1).subscription_status).toBe('past_due')
    })

    it('gives nothing back for a lapsed subscription sent by Restore purchases', async () => {
        useStoreDb(mine())
        const lapsed = appleTransaction({ expiresDate: NOW.getTime() - DAY }, NOW.getTime() - 10 * DAY)
        expect(await recordStorePurchase(adminOf(1), { ...apple(lapsed), restore: true }, NOW)).toEqual({ ok: false, reason: 'expired' })
    })

    it('reads Xcode StoreKit testing only where the hub accepts it', async () => {
        useStoreDb(mine())
        const xcode = { store: 'apple' as const, jws: unsignedXcodeJws(appleTransaction({ environment: 'Xcode' }, NOW.getTime())) }
        await expect(record(1, xcode)).rejects.toMatchObject({ status: 422 })
        vi.stubEnv('APPLE_IAP_ACCEPT_XCODE', '1')
        expect(await record(1, xcode)).toMatchObject({ ok: true, kind: 'plan' })
        expect(row(1).store_environment).toBe('Xcode')
    })

    it('waits for a Google Play payment still pending, then acknowledges what it applied', async () => {
        useStoreDb(workspace(1, { store_account_token: TEST_GOOGLE_ACCOUNT_TOKEN }))
        m.fetchGoogleSubscription.mockResolvedValueOnce(googlePurchase({ subscriptionState: 'SUBSCRIPTION_STATE_PENDING' }, {}, NOW.getTime()))
        expect(await record(1, google('rerun.pro.monthly'))).toEqual({ ok: false, reason: 'pending' })
        m.fetchGoogleSubscription.mockResolvedValueOnce(googlePurchase({}, {}, NOW.getTime()))
        expect(await record(1, google('rerun.pro.monthly'))).toMatchObject({ ok: true, kind: 'plan' })
        expect(m.acknowledgeGoogleSubscription).toHaveBeenCalledWith(expect.anything(), 'token-1', 'rerun.pro.monthly')
    })

    it('answers unknown_product for a product this hub does not sell', async () => {
        useStoreDb(mine())
        expect(await record(1, apple(appleTransaction({ productId: 'rerun.base.monthly' }, NOW.getTime())))).toEqual({ ok: false, reason: 'unknown_product' })
    })
})

describe('recordStorePurchase · the options', () => {
    it('records an option on a Stripe plan and adds its accounts to Stripe’s', async () => {
        useStoreDb(mine(onStripe))
        m.retrieveStripeSubscription.mockResolvedValue({ status: 'active', items: { data: [] } })
        expect(await record(1, apple(appleOption('rerun.linkedin.2', {}, NOW.getTime())))).toEqual({ ok: true, productId: 'rerun.linkedin.2', kind: 'linkedin_slot' })
        expect(purchases()).toEqual([expect.objectContaining({ workspace_id: 1, provider: 'apple', purchase_id: '3000000001', product_id: 'rerun.linkedin.2', kind: 'linkedin_slot', expires_at: at(NOW.getTime() + 30 * DAY), revoked_at: null })])
        expect(m.syncWorkspaceAppSlots).toHaveBeenCalledWith(expect.anything(), 1, expect.objectContaining({ linkedin_slot: 0 }), { periodAdvanced: false })
        expect(row(1).billing_provider).toBe('stripe')
    })

    it('applies an option again when the app resends it after its accounts failed to land', async () => {
        useStoreDb(mine(onStripe))
        m.retrieveStripeSubscription.mockResolvedValue({ status: 'active', items: { data: [] } })
        m.syncWorkspaceAppSlots.mockRejectedValueOnce(new Error('database down'))
        const option = apple(appleOption('rerun.linkedin.2', {}, NOW.getTime()))
        await expect(record(1, option)).rejects.toThrow('database down')
        expect(await record(1, option)).toMatchObject({ ok: true })
        expect(m.syncWorkspaceAppSlots).toHaveBeenCalledTimes(2)
        expect(purchases()[0].applied_at).toBe(NOW.toISOString())
        await record(1, option)
        expect(m.syncWorkspaceAppSlots).toHaveBeenCalledTimes(2)
    })

    it('refuses an option to a workspace without a plan, and one already over', async () => {
        useStoreDb(mine({ subscription_status: 'canceled' }))
        expect(await record(1, apple(appleOption('rerun.machine.medium', {}, NOW.getTime())))).toEqual({ ok: false, reason: 'expired' })
        useStoreDb(mine(onApple))
        expect(await record(1, apple(appleOption('rerun.machine.medium', { expiresDate: NOW.getTime() - DAY }, NOW.getTime() - 31 * DAY)))).toEqual({ ok: false, reason: 'expired' })
        expect(purchases()).toEqual([])
    })

    it('lands a machine at once on top of the plan, and keeps its row when it moves up a level', async () => {
        useStoreDb(mine(onApple))
        await record(1, apple(appleOption('rerun.machine.medium', {}, NOW.getTime())))
        expect(row(1).machine_size).toBe('medium')
        await record(1, apple(appleOption('rerun.machine.large', { transactionId: '3000000002' }, NOW.getTime())))
        expect(purchases()).toEqual([expect.objectContaining({ purchase_id: '3000000001', product_id: 'rerun.machine.large' })])
        expect(row(1).machine_size).toBe('large')
        expect(m.applyMachineSize).toHaveBeenCalledTimes(2)
    })

    it('adds the storage packs of the store to the ones Stripe bills', async () => {
        useStoreDb(mine({ ...onStripe, storage_packs: 1 }))
        m.retrieveStripeSubscription.mockResolvedValue({ status: 'active', items: { data: [] } })
        await record(1, apple(appleOption('rerun.storage.3', {}, NOW.getTime())))
        expect(row(1).storage_packs).toBe(3)
    })

    describe('of a lifetime workspace', () => {
        const lifetime = { plan: 'lifetime', subscription_status: 'active' }
        const oneStripeAccount = { status: 'active', items: { data: [{ id: 'si_1', quantity: 1, price: { id: 'price_linkedin_slot' } }] } }

        it('gives it the account it paid for', async () => {
            useStoreDb(mine(lifetime))
            expect(await record(1, apple(appleOption('rerun.linkedin.1', {}, NOW.getTime())))).toEqual({ ok: true, productId: 'rerun.linkedin.1', kind: 'linkedin_slot' })
            expect(purchases()).toEqual([expect.objectContaining({ workspace_id: 1, product_id: 'rerun.linkedin.1' })])
            expect(m.retrieveStripeSubscription).not.toHaveBeenCalled()
        })

        it('keeps the accounts its add-ons subscription pays when the store level moves up', async () => {
            useStoreDb(mine({ ...lifetime, stripe_addons_subscription_id: 'sub_addons' }))
            m.retrieveStripeSubscription.mockResolvedValue(oneStripeAccount)
            await record(1, apple(appleOption('rerun.linkedin.1', {}, NOW.getTime())))
            expect(m.syncWorkspaceAppSlots).toHaveBeenLastCalledWith(expect.anything(), 1, expect.objectContaining({ linkedin_slot: 1 }), { periodAdvanced: false })
            await record(1, apple(appleOption('rerun.linkedin.2', { transactionId: '3000000002' }, NOW.getTime())))
            expect(m.retrieveStripeSubscription).toHaveBeenLastCalledWith('sub_addons')
            expect(m.syncWorkspaceAppSlots).toHaveBeenLastCalledWith(expect.anything(), 1, expect.objectContaining({ linkedin_slot: 1 }), { periodAdvanced: true })
        })

        it.each([
            ['a machine on the lifetime plan', lifetime, 'rerun.machine.medium'],
            ['storage on the lifetime plan', lifetime, 'rerun.storage.1'],
            ['an account on the restricted lifetime plan', { ...lifetime, plan: 'lifetime_restricted' }, 'rerun.linkedin.1'],
        ])('refuses %s', async (_label, overrides, productId) => {
            useStoreDb(mine(overrides))
            expect(await record(1, apple(appleOption(productId, {}, NOW.getTime())))).toEqual({ ok: false, reason: 'not_sold' })
            expect(purchases()).toEqual([])
        })
    })

    it('moves a Google option to the token of its new level', async () => {
        useStoreDb(workspace(1, { ...onApple, store_account_token: TEST_GOOGLE_ACCOUNT_TOKEN }))
        m.fetchGoogleSubscription.mockResolvedValueOnce(googlePaidPurchase({}, NOW.getTime(), 'rerun.whatsapp.1'))
        await record(1, google('rerun.whatsapp.1', 'token-a'))
        m.fetchGoogleSubscription.mockResolvedValueOnce(googlePaidPurchase({ linkedPurchaseToken: 'token-a' }, NOW.getTime(), 'rerun.whatsapp.2'))
        expect(await record(1, google('rerun.whatsapp.2', 'token-b'))).toMatchObject({ ok: true, kind: 'whatsapp_slot' })
        expect(purchases()).toEqual([expect.objectContaining({ provider: 'google', purchase_id: 'token-b', product_id: 'rerun.whatsapp.2' })])
        expect(m.syncWorkspaceAppSlots).toHaveBeenLastCalledWith(expect.anything(), 1, expect.anything(), { periodAdvanced: true })
    })
})

describe('recordStorePurchase · the credit', () => {
    it('grants a pack once, whoever reports it again', async () => {
        useStoreDb(mine(onApple))
        const pack = apple(appleConsumableTransaction('rerun.credit.5000', {}, NOW.getTime()))
        expect(await record(1, pack)).toEqual({ ok: true, productId: 'rerun.credit.5000', kind: 'credit' })
        expect(await record(1, pack)).toEqual({ ok: true, productId: 'rerun.credit.5000', kind: 'credit' })
        expect(row(1).rerun_topup_micros).toBe(50_000_000)
        expect(purchases()).toEqual([expect.objectContaining({ purchase_id: '4000000001', kind: 'credit', product_id: 'rerun.credit.5000' })])
    })

    it('consumes a Google pack once the credit is granted', async () => {
        useStoreDb(workspace(1, { store_account_token: TEST_GOOGLE_ACCOUNT_TOKEN }))
        m.fetchGoogleProduct.mockResolvedValue(googleProduct())
        expect(await record(1, google('rerun.credit.1000', 'pack-1'))).toMatchObject({ ok: true, kind: 'credit' })
        expect(row(1).rerun_topup_micros).toBe(10_000_000)
        expect(m.consumeGoogleProduct).toHaveBeenCalledWith(expect.anything(), 'rerun.credit.1000', 'pack-1')
    })

    it('grants nothing while Google waits for the payment', async () => {
        useStoreDb(workspace(1, { store_account_token: TEST_GOOGLE_ACCOUNT_TOKEN }))
        m.fetchGoogleProduct.mockResolvedValue(googleProduct({ purchaseState: 2 }))
        expect(await record(1, google('rerun.credit.1000', 'pack-1'))).toEqual({ ok: false, reason: 'pending' })
        expect(m.consumeGoogleProduct).not.toHaveBeenCalled()
    })

    it('grants a pack to the workspace whose token it carries', async () => {
        useStoreDb(workspace(1), mine({ id: 2 }))
        expect(await record(1, apple(appleConsumableTransaction(undefined, {}, NOW.getTime())))).toEqual({ ok: false, reason: 'linked_elsewhere' })
        expect(row(2).rerun_topup_micros).toBe(10_000_000)
        expect(row(1).rerun_topup_micros).toBe(0)
    })

    it('sells no credit to an organization’s workspace', async () => {
        useStoreDb(mine({ organization_id: 'org-1' }))
        expect(await record(1, apple(appleConsumableTransaction(undefined, {}, NOW.getTime())))).toEqual({ ok: false, reason: 'not_sold' })
    })
})

// The store has charged by the time the hub answers: whatever the app is offered must be accepted.
describe('recordStorePurchase · what getStoreBilling offers', () => {
    const freshDb = useStoreDb

    it.each([
        ['without a plan', {}],
        ['on a Stripe plan', onStripe],
        ['on an App Store plan', onApple],
        ['whose plan is over', { subscription_status: 'canceled' }],
        ['on the lifetime plan', { plan: 'lifetime', subscription_status: 'active' }],
        ['on the restricted lifetime plan', { plan: 'lifetime_restricted', subscription_status: 'active' }],
        ['of an organization', { organization_id: 'org-1', subscription_status: 'active' }],
        ['that is a sandbox', { is_sandbox: true }],
    ])('is accepted from a workspace %s', async (_label, overrides) => {
        vi.stubEnv('MOBILE_IOS_STORE_BILLING_BUILD', '120')
        m.retrieveStripeSubscription.mockResolvedValue({ status: 'active', items: { data: [] } })
        const request = new Request('https://app.rerun.build/api/v1/billing/store', { headers: { 'x-rerun-client': 'ios/1.4.0 (120)' } })
        useStoreDb(mine(overrides))
        const { productIds } = await getStoreBilling(request, adminOf(1), 'apple', NOW)
        for (const productId of productIds) {
            const kind = storeProduct(productId)!.kind
            if (kind === 'plan') continue
            freshDb(mine(overrides))
            const transaction = kind === 'credit' ? appleConsumableTransaction(productId, {}, NOW.getTime()) : appleOption(productId, {}, NOW.getTime())
            expect(await record(1, apple(transaction)), productId).toEqual({ ok: true, productId, kind })
        }
    })
})

describe('recordStorePurchase · a hub that sells nothing', () => {
    it('answers not_sold through an unconfigured store', async () => {
        useStoreDb(mine())
        vi.stubEnv('APPLE_APP_APPLE_ID', '')
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: false, reason: 'not_sold' })
    })
})

describe('recordStorePurchase · a purchase nobody paid for, on the production hub', () => {
    it('opens the trial without a card for a Sandbox plan, and nothing of the store', async () => {
        vi.stubEnv('STORE_SANDBOX_GRANTS', '')
        m.startCardlessTrialFor.mockResolvedValue(true)
        useStoreDb(mine())
        expect(await record(1, apple(appleTransaction({}, NOW.getTime())))).toEqual({ ok: true, productId: 'rerun.pro.monthly', kind: 'plan' })
        expect(m.startCardlessTrialFor).toHaveBeenCalledWith(1, 'ios', undefined)
        expect(row(1)).toMatchObject({ billing_provider: null, store_subscription_id: null })
    })

    it('grants a Sandbox pack only to the workspaces App Review buys from', async () => {
        vi.stubEnv('STORE_SANDBOX_GRANTS', '')
        useStoreDb(mine())
        expect(await record(1, apple(appleConsumableTransaction('rerun.credit.1000', {}, NOW.getTime())))).toEqual({ ok: false, reason: 'not_sold' })
        expect(row(1).rerun_topup_micros ?? 0).toBe(0)
        vi.stubEnv('STORE_SANDBOX_WORKSPACE_IDS', '1')
        expect(await record(1, apple(appleConsumableTransaction('rerun.credit.1000', {}, NOW.getTime())))).toMatchObject({ ok: true, kind: 'credit' })
    })
})

