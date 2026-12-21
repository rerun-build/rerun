// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { DAY, NOW, m, purchases, resetStoreMocks, row, useStoreDb, workspace } from './store-billing.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TEST_APPLE_VERIFIER_OPTIONS, signAppleJws } from '@/ee/test/apple-signing'
import { TEST_ACCOUNT_TOKEN, appleOption, appleRenewal, appleRenewalInfo } from '@/ee/test/apple-payloads'
import { googlePaidPurchase } from '@/ee/test/google-payloads'
import { sweepStoreSubscriptions } from './sweep'

const at = (ms: number) => new Date(ms).toISOString()
const HOUR = 3_600_000
const fetchApple = vi.fn()
const sweep = (options = {}) => sweepStoreSubscriptions(NOW, { fetchApple, verifierOptions: TEST_APPLE_VERIFIER_OPTIONS, ...options })

const applePlan = (overrides: Record<string, unknown> = {}) =>
    workspace(1, { store_account_token: TEST_ACCOUNT_TOKEN, billing_provider: 'apple', store_subscription_id: '2000000001', store_environment: 'Sandbox', subscription_status: 'trialing', current_period_end: at(NOW.getTime() + 30 * 60_000), ...overrides })

beforeEach(() => {
    resetStoreMocks()
    fetchApple.mockReset()
    vi.stubEnv('APPLE_IAP_ISSUER_ID', 'issuer')
    vi.stubEnv('APPLE_IAP_KEY_ID', 'key')
    vi.stubEnv('APPLE_IAP_PRIVATE_KEY', '-----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----')
})

describe('sweepStoreSubscriptions', () => {
    it('applies what Apple says of a plan whose period ends within the hour', async () => {
        useStoreDb(applePlan())
        fetchApple.mockResolvedValue({ signedTransactionInfo: signAppleJws(appleRenewal({}, NOW.getTime())), signedRenewalInfo: signAppleJws(appleRenewalInfo({}, NOW.getTime())) })
        expect(await sweep()).toEqual({ considered: 1, applied: 1, unchanged: 0, failed: [] })
        expect(fetchApple).toHaveBeenCalledWith(expect.anything(), expect.anything(), '2000000001', 'Sandbox')
        expect(row(1).subscription_status).toBe('active')
    })

    it('reads an option whose period ends within the hour, and lets it lapse', async () => {
        const db = useStoreDb(applePlan({ subscription_status: 'active', current_period_end: at(NOW.getTime() + 20 * DAY), machine_size: 'medium' }))
        db.rows('store_purchases').push({ workspace_id: 1, provider: 'apple', purchase_id: '3000000001', product_id: 'rerun.machine.medium', kind: 'machine', environment: 'Sandbox', expires_at: at(NOW.getTime() - HOUR), cancel_at: null, revoked_at: null, updated_at: at(NOW.getTime() - 30 * DAY) })
        fetchApple.mockResolvedValue({ signedTransactionInfo: signAppleJws(appleOption('rerun.machine.medium', { expiresDate: NOW.getTime() - HOUR }, NOW.getTime() - 30 * DAY)), signedRenewalInfo: null })
        expect(await sweep()).toMatchObject({ considered: 1, applied: 1 })
        expect(row(1).machine_size).toBe('small')
        expect(purchases()[0].updated_at).toBe(NOW.toISOString())
    })

    it('leaves alone what is far from its end, and what Apple knows nothing of', async () => {
        useStoreDb(applePlan({ current_period_end: at(NOW.getTime() + 3 * DAY) }), applePlan({ id: 2, store_account_token: null, store_subscription_id: '9' }))
        fetchApple.mockResolvedValue(null)
        expect(await sweep()).toEqual({ considered: 1, applied: 0, unchanged: 1, failed: [] })
    })

    it('acknowledges a Google purchase both the app and the notification missed', async () => {
        useStoreDb(workspace(1, { billing_provider: 'google', store_subscription_id: 'token-1', subscription_status: 'active', current_period_end: at(NOW.getTime()) }))
        m.fetchGoogleSubscription.mockResolvedValue(googlePaidPurchase({ acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING' }, NOW.getTime()))
        expect(await sweep()).toMatchObject({ applied: 1 })
        expect(m.acknowledgeGoogleSubscription).toHaveBeenCalledWith(expect.anything(), 'token-1', 'rerun.pro.monthly')
    })

    it('writes nothing on a dry run, and reports a failure without stopping', async () => {
        useStoreDb(applePlan(), applePlan({ id: 2, store_account_token: null, store_subscription_id: '2000000009' }))
        fetchApple.mockResolvedValueOnce({ signedTransactionInfo: signAppleJws(appleRenewal({}, NOW.getTime())), signedRenewalInfo: null }).mockRejectedValueOnce(new Error('Apple down'))
        expect(await sweep({ dryRun: true })).toMatchObject({ considered: 2, applied: 0, failed: ['workspace 2: Apple down'] })
        expect(row(1).subscription_status).toBe('trialing')
        expect(purchases()).toEqual([])
    })

    it('sweeps nothing without the App Store Server API key nor Google Play', async () => {
        useStoreDb(applePlan())
        vi.stubEnv('APPLE_IAP_PRIVATE_KEY', '')
        vi.stubEnv('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON', '')
        expect(await sweep()).toEqual({ considered: 0, applied: 0, unchanged: 0, failed: [] })
    })
})
