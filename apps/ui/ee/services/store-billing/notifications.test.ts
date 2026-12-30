// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { DAY, NOW, adminOf, m, purchases, resetStoreMocks, row, useStoreDb, workspace } from './store-billing.harness'
import type { ResponseBodyV2DecodedPayload } from '@apple/app-store-server-library'
import { beforeEach, describe, expect, it } from 'vitest'
import { signAppleJws } from '@/ee/test/apple-signing'
import { TEST_ACCOUNT_TOKEN, TEST_APPLE_CONFIG, appleConsumableTransaction, appleNotification, appleOption, appleRenewal, appleRenewalInfo, appleTransaction } from '@/ee/test/apple-payloads'
import { TEST_GOOGLE_ACCOUNT_TOKEN, TEST_GOOGLE_CONFIG, googlePaidPurchase, googleProduct } from '@/ee/test/google-payloads'
import { handleAppleNotification, handleGooglePlayNotification } from './notifications'
import { recordStorePurchase } from './purchase'

const at = (ms: number) => new Date(ms).toISOString()
const notify = (type: string, transaction: object, subtype?: string, renewal?: object, now = NOW) =>
    handleAppleNotification(TEST_APPLE_CONFIG, appleNotification(type, subtype, { signedTransactionInfo: signAppleJws(transaction), ...(renewal ? { signedRenewalInfo: signAppleJws(renewal) } : {}) }) as unknown as ResponseBodyV2DecodedPayload, now)

const mine = (overrides: Record<string, unknown> = {}) => workspace(1, { store_account_token: TEST_ACCOUNT_TOKEN, ...overrides })

beforeEach(resetStoreMocks)

describe('handleAppleNotification · the plan', () => {
    it('opens the plan from the store alone when the app never reported it (SUBSCRIBED)', async () => {
        useStoreDb(mine())
        expect(await notify('SUBSCRIBED', appleTransaction({}, NOW.getTime()), 'INITIAL_BUY')).toBe('applied')
        expect(row(1)).toMatchObject({ billing_provider: 'apple', subscription_status: 'trialing' })
    })

    it('converts the trial on its first renewal and wakes the capped coworkers (DID_RENEW)', async () => {
        useStoreDb(mine({ billing_provider: 'apple', store_subscription_id: '2000000001', subscription_status: 'trialing', current_period_end: at(NOW.getTime()), max_agents: 3 }))
        expect(await notify('DID_RENEW', appleRenewal({}, NOW.getTime()))).toBe('applied')
        expect(row(1)).toMatchObject({ subscription_status: 'active', max_agents: null, first_paid_at: NOW.toISOString() })
        expect(m.wakePlanLimitedAgents).toHaveBeenCalledWith(1)
    })

    it('tells the admins once of a renewal the store could not charge (DID_FAIL_TO_RENEW)', async () => {
        const paid = { billing_provider: 'apple', store_subscription_id: '2000000001', subscription_status: 'active', current_period_end: at(NOW.getTime() - DAY), first_paid_at: at(NOW.getTime() - 30 * DAY) }
        useStoreDb(mine(paid))
        const lapsed = appleRenewal({ expiresDate: NOW.getTime() - DAY }, NOW.getTime() - 31 * DAY)
        const retrying = appleRenewalInfo({ isInBillingRetryPeriod: true }, NOW.getTime())
        expect(await notify('DID_FAIL_TO_RENEW', lapsed, undefined, retrying)).toBe('applied')
        expect(row(1).subscription_status).toBe('past_due')
        expect(m.sendPaymentFailedNotice).toHaveBeenCalledWith(expect.anything(), 1, expect.objectContaining({ id: null, firstCharge: false }))
        await notify('DID_FAIL_TO_RENEW', lapsed, undefined, retrying)
        expect(m.sendPaymentFailedNotice).toHaveBeenCalledTimes(1)
    })

    it('ends the right to run on a refund of the plan (REFUND)', async () => {
        useStoreDb(mine({ billing_provider: 'apple', store_subscription_id: '2000000001', subscription_status: 'active', current_period_end: at(NOW.getTime() + 30 * DAY) }))
        expect(await notify('REFUND', appleRenewal({ revocationDate: NOW.getTime() - 1000 }, NOW.getTime()))).toBe('applied')
        expect(row(1).subscription_status).toBe('canceled')
        expect(m.requestBoxRestore).not.toHaveBeenCalled()
    })

    it('records the end of access once auto-renewal is off (DID_CHANGE_RENEWAL_STATUS)', async () => {
        useStoreDb(mine({ billing_provider: 'apple', store_subscription_id: '2000000001', subscription_status: 'trialing', current_period_end: at(NOW.getTime() + 3 * DAY) }))
        await notify('DID_CHANGE_RENEWAL_STATUS', appleTransaction({}, NOW.getTime()), 'AUTO_RENEW_DISABLED', appleRenewalInfo({ autoRenewStatus: 0 }, NOW.getTime()))
        expect(row(1).subscription_cancel_at).toBe(at(NOW.getTime() + 3 * DAY))
    })

    it('leaves a Stripe plan alone', async () => {
        useStoreDb(mine({ billing_provider: 'stripe', stripe_subscription_id: 'sub_1', subscription_status: 'active' }))
        expect(await notify('SUBSCRIBED', appleTransaction({}, NOW.getTime()), 'INITIAL_BUY')).toBe('conflict')
        expect(row(1).billing_provider).toBe('stripe')
    })

    it('answers a subscription no workspace of this hub holds without a write', async () => {
        useStoreDb(workspace(1))
        expect(await notify('SUBSCRIBED', appleTransaction({}, NOW.getTime()), 'INITIAL_BUY')).toBe('unknown')
    })

    it('ignores a consumption request, which asks for usage Rerun does not send', async () => {
        useStoreDb(mine())
        expect(await notify('CONSUMPTION_REQUEST', appleConsumableTransaction(undefined, {}, NOW.getTime()))).toBe('ignored')
    })
})

describe('handleAppleNotification · the options and packs', () => {
    const onPlan = { billing_provider: 'apple', store_subscription_id: '2000000001', subscription_status: 'active', current_period_end: at(NOW.getTime() + 20 * DAY) }

    it('stamps a refunded option and takes its accounts back at once (REFUND)', async () => {
        useStoreDb(mine(onPlan))
        await recordStorePurchase(adminOf(1), { store: 'apple', jws: signAppleJws(appleOption('rerun.whatsapp.2', {}, NOW.getTime())) }, NOW)
        expect(await notify('REFUND', appleOption('rerun.whatsapp.2', { revocationDate: NOW.getTime() }, NOW.getTime()))).toBe('applied')
        expect(purchases()[0]).toMatchObject({ product_id: 'rerun.whatsapp.2', revoked_at: NOW.toISOString() })
        expect(m.syncWorkspaceAppSlots).toHaveBeenLastCalledWith(expect.anything(), 1, expect.anything(), { periodAdvanced: true })
    })

    it('keeps the accounts a lifetime workspace pays on the web when its store option lapses (EXPIRED)', async () => {
        useStoreDb(mine({ plan: 'lifetime', subscription_status: 'active', stripe_addons_subscription_id: 'sub_addons' }))
        m.retrieveStripeSubscription.mockResolvedValue({ status: 'active', items: { data: [{ id: 'si_1', quantity: 1, price: { id: 'price_linkedin_slot' } }] } })
        const option = appleOption('rerun.linkedin.1', { expiresDate: NOW.getTime() + DAY }, NOW.getTime())
        await recordStorePurchase(adminOf(1), { store: 'apple', jws: signAppleJws(option) }, NOW)
        expect(await notify('EXPIRED', option, 'VOLUNTARY', undefined, new Date(NOW.getTime() + 2 * DAY))).toBe('applied')
        expect(m.syncWorkspaceAppSlots).toHaveBeenLastCalledWith(expect.anything(), 1, expect.objectContaining({ linkedin_slot: 1 }), { periodAdvanced: true })
    })

    it('lets an option lapse (EXPIRED)', async () => {
        useStoreDb(mine(onPlan))
        const option = appleOption('rerun.machine.medium', { expiresDate: NOW.getTime() + DAY }, NOW.getTime())
        await recordStorePurchase(adminOf(1), { store: 'apple', jws: signAppleJws(option) }, NOW)
        expect(row(1).machine_size).toBe('medium')
        expect(await notify('EXPIRED', option, 'VOLUNTARY', undefined, new Date(NOW.getTime() + 2 * DAY))).toBe('applied')
        expect(row(1).machine_size).toBe('small')
    })

    it('keeps the slot and the machine a lifetime workspace pays on Stripe when an option it bought before lapses (EXPIRED)', async () => {
        const over = new Date(NOW.getTime() + 2 * DAY)
        const lapsing = [appleOption('rerun.linkedin.1', { expiresDate: NOW.getTime() + DAY }, NOW.getTime()), appleOption('rerun.machine.medium', { transactionId: '3000000002', originalTransactionId: '3000000002', expiresDate: NOW.getTime() + DAY }, NOW.getTime())]
        useStoreDb(mine(onPlan))
        for (const option of lapsing) await recordStorePurchase(adminOf(1), { store: 'apple', jws: signAppleJws(option) }, NOW)
        Object.assign(row(1), { plan: 'lifetime', billing_provider: null, store_subscription_id: null, stripe_addons_subscription_id: 'sub_addons' })
        m.retrieveStripeSubscription.mockResolvedValue({ status: 'active', items: { data: [{ price: { id: 'price_linkedin_slot' }, quantity: 1 }, { price: { id: 'price_machine_medium' }, quantity: 1 }] } })

        for (const option of lapsing) expect(await notify('EXPIRED', option, 'VOLUNTARY', undefined, over)).toBe('applied')
        expect(m.retrieveStripeSubscription).toHaveBeenCalledWith('sub_addons')
        expect(m.syncWorkspaceAppSlots).toHaveBeenLastCalledWith(expect.anything(), 1, expect.objectContaining({ linkedin_slot: 1 }), { periodAdvanced: true })
        expect(row(1).machine_size).toBe('medium')
    })

    it('grants a pack the app never reported, then takes back a refund of it once (ONE_TIME_CHARGE, REFUND)', async () => {
        useStoreDb(mine(onPlan))
        expect(await notify('ONE_TIME_CHARGE', appleConsumableTransaction('rerun.credit.2000', {}, NOW.getTime()))).toBe('applied')
        expect(row(1).rerun_topup_micros).toBe(20_000_000)
        const refunded = appleConsumableTransaction('rerun.credit.2000', { revocationDate: NOW.getTime() }, NOW.getTime())
        expect(await notify('REFUND', refunded)).toBe('applied')
        expect(await notify('REFUND', refunded)).toBe('applied')
        expect(row(1).rerun_topup_micros).toBe(0)
        expect(purchases()[0]).toMatchObject({ kind: 'credit', revoked_at: expect.any(String) })
    })
})

describe('handleGooglePlayNotification', () => {
    const subscriptionPush = (notificationType: number, purchaseToken = 'token-1') => ({ packageName: TEST_GOOGLE_CONFIG.packageName, subscriptionNotification: { notificationType, purchaseToken, subscriptionId: 'rerun.pro.monthly' } })

    it('reads the plan again, applies it and acknowledges it (SUBSCRIPTION_PURCHASED)', async () => {
        useStoreDb(workspace(1, { store_account_token: TEST_GOOGLE_ACCOUNT_TOKEN }))
        m.fetchGoogleSubscription.mockResolvedValue(googlePaidPurchase({ acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING' }, NOW.getTime()))
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, subscriptionPush(4), NOW)).toBe('applied')
        expect(row(1)).toMatchObject({ billing_provider: 'google', store_subscription_id: 'token-1', subscription_status: 'active' })
        expect(m.acknowledgeGoogleSubscription).toHaveBeenCalledWith(expect.anything(), 'token-1', 'rerun.pro.monthly')
    })

    it('reads a revoked plan as over (SUBSCRIPTION_REVOKED)', async () => {
        useStoreDb(workspace(1, { billing_provider: 'google', store_subscription_id: 'token-1', subscription_status: 'active', current_period_end: at(NOW.getTime() + 30 * DAY) }))
        m.fetchGoogleSubscription.mockResolvedValue(googlePaidPurchase({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' }, NOW.getTime()))
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, subscriptionPush(12), NOW)).toBe('applied')
        expect(row(1).subscription_status).toBe('canceled')
    })

    it('grants a pack and consumes it (ONE_TIME_PRODUCT_PURCHASED), takes it back once voided', async () => {
        useStoreDb(workspace(1, { store_account_token: TEST_GOOGLE_ACCOUNT_TOKEN }))
        m.fetchGoogleProduct.mockResolvedValue(googleProduct())
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, { oneTimeProductNotification: { notificationType: 1, purchaseToken: 'pack-1', sku: 'rerun.credit.10000' } }, NOW)).toBe('applied')
        expect(row(1).rerun_topup_micros).toBe(100_000_000)
        expect(m.consumeGoogleProduct).toHaveBeenCalledWith(expect.anything(), 'rerun.credit.10000', 'pack-1')
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, { voidedPurchaseNotification: { purchaseToken: 'pack-1', productType: 2 } }, NOW)).toBe('applied')
        expect(row(1).rerun_topup_micros).toBe(0)
    })

    it('ignores another app, a test message and a purchase Google does not know', async () => {
        useStoreDb(workspace(1))
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, { ...subscriptionPush(4), packageName: 'com.other.app' }, NOW)).toBe('ignored')
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, { testNotification: { version: '1.0' } }, NOW)).toBe('ignored')
        m.fetchGoogleSubscription.mockResolvedValue(null)
        expect(await handleGooglePlayNotification(TEST_GOOGLE_CONFIG, subscriptionPush(4), NOW)).toBe('unknown')
    })
})
