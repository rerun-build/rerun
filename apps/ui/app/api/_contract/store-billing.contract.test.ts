import { mobileApi, type StoreBilling } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { CONTRACT_WORKSPACE, callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The paywall of the mobile app: what it may sell through its store, and the purchases it hands over.
// The store billing service runs for real on a fake database; only Apple's root (the test chain signs
// the transactions), Stripe and what lies past the workspace write are replaced.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

const STORE_BUILD = 'ios/1.4.0 (120)'
const ACCOUNT_TOKEN = '7d7c1c5e-8b8b-4b5e-9d47-0f9a4b0c2a11'

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/cloud/billing')>()), BILLING_ENABLED: true }))
// The routes reach the service through Rerun Cloud; this runs Rerun Cloud's, with or without cloud/.
vi.mock('@rerun/cloud/billing.server', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/cloud/billing.server')>()), ...(await vi.importActual<object>('@/ee/services/store-billing.service')) }))
vi.mock('@rerun/cloud/engines', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/cloud/engines')>()), applyMachineSize: vi.fn(), requestBoxRestore: vi.fn() }))
vi.mock('@/ee/lib/billing/apple/verify', async () => {
    const actual = await vi.importActual<typeof import('@/ee/lib/billing/apple/verify')>('@/ee/lib/billing/apple/verify')
    const { TEST_APPLE_VERIFIER_OPTIONS: options } = await vi.importActual<typeof import('@/ee/test/apple-signing')>('@/ee/test/apple-signing')
    return { ...actual, verifyAppleTransaction: (config: never, jws: string) => actual.verifyAppleTransaction(config, jws, options) }
})

const { signAppleJws } = await vi.importActual<typeof import('@/ee/test/apple-signing')>('@/ee/test/apple-signing')
const { appleConsumableTransaction, appleTransaction } = await vi.importActual<typeof import('@/ee/test/apple-payloads')>('@/ee/test/apple-payloads')

function useWorkspace(overrides: Record<string, unknown> = {}) {
    const row = {
        ...CONTRACT_WORKSPACE,
        plan: 'base',
        subscription_status: null,
        rerun_topup_micros: 3_500_000,
        billing_provider: null,
        store_subscription_id: null,
        store_account_token: ACCOUNT_TOKEN,
        store_environment: null,
        store_product_id: null,
        is_sandbox: false,
        stripe_subscription_id: null,
        stripe_addons_subscription_id: null,
        stripe_price_id: null,
        subscription_cancel_at: null,
        subscription_cancel_requested_at: null,
        first_paid_at: null,
        machine_size: 'small',
        storage_packs: 0,
        ...overrides,
    }
    state.db = fakeSupabase(tableResolver({ workspaces: [row], store_purchases: [], workspace_apps: [] }))
    state.ctx = contractContext(state.db)
}

describe('The paywall of the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        vi.unstubAllEnvs()
        vi.stubEnv('APPLE_APP_APPLE_ID', '6825274993')
        vi.stubEnv('MOBILE_IOS_STORE_BILLING_BUILD', '120')
        // The purchases here are the Sandbox's, which a hub that is not production grants.
        vi.stubEnv('STORE_SANDBOX_GRANTS', 'all')
        useWorkspace()
    })

    it('reads what the store may sell and what the workspace holds', async () => {
        const { GET } = await import('@/app/api/v1/billing/store/route')
        const view = (await expectContract(mobileApi.getStoreBilling, await callRoute(GET, mobileApi.getStoreBilling, { client: STORE_BUILD }))) as StoreBilling
        expect(view).toMatchObject({ provider: 'apple', sold: true, accountToken: ACCOUNT_TOKEN, plan: { offer: 'trial', reason: null }, credits: 350, creditTotal: 350, options: { machine: 'small', storeProducts: [] } })
        expect(view.productIds).toContain('rerun.pro.monthly')
    })

    it('reads that nothing is sold to a build from before the paywall', async () => {
        const { GET } = await import('@/app/api/v1/billing/store/route')
        const view = (await expectContract(mobileApi.getStoreBilling, await callRoute(GET, mobileApi.getStoreBilling, { client: 'ios/1.3.0 (100)' }))) as StoreBilling
        expect(view).toMatchObject({ sold: false, productIds: [], plan: { offer: 'none', reason: 'not_sold' } })
    })

    it('hands a credit pack over and reads it granted', async () => {
        const { POST } = await import('@/app/api/v1/billing/store/purchases/route')
        const body = { store: 'apple', jws: signAppleJws(appleConsumableTransaction('rerun.credit.1000')) }
        expect(await expectContract(mobileApi.postStorePurchase, await callRoute(POST, mobileApi.postStorePurchase, { client: STORE_BUILD, body }))).toEqual({ ok: true, productId: 'rerun.credit.1000', kind: 'credit' })
    })

    it('reads the refusal of a second plan beside a Stripe one', async () => {
        useWorkspace({ billing_provider: 'stripe', stripe_subscription_id: 'sub_1', subscription_status: 'active' })
        const { POST } = await import('@/app/api/v1/billing/store/purchases/route')
        const body = { store: 'apple', jws: signAppleJws(appleTransaction()) }
        expect(await expectContract(mobileApi.postStorePurchase, await callRoute(POST, mobileApi.postStorePurchase, { client: STORE_BUILD, body }))).toEqual({ ok: false, reason: 'billed_on_web' })
    })

    it('answers 422 to a transaction that does not verify', async () => {
        const { POST } = await import('@/app/api/v1/billing/store/purchases/route')
        await expectContract(mobileApi.postStorePurchase, await callRoute(POST, mobileApi.postStorePurchase, { client: STORE_BUILD, body: { store: 'apple', jws: 'a.b.c' } }), 422)
    })

    it('answers 403 to a member who does not run the billing', async () => {
        state.ctx = contractContext(state.db!, { role: 'member', permissions: new Set() })
        const { POST } = await import('@/app/api/v1/billing/store/purchases/route')
        await expectContract(mobileApi.postStorePurchase, await callRoute(POST, mobileApi.postStorePurchase, { client: STORE_BUILD, body: { store: 'apple', jws: 'a.b.c' } }), 403)
    })
})
