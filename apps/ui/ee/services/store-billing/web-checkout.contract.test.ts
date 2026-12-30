import { mobileApi, STOREFRONT_HEADER, type StoreWebCheckout } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { verifyActionLinkToken } from '@/ee/lib/billing/action-link'
import { CONTRACT_WORKSPACE, callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The app's way to the web checkout in the United States: a signed `/go` link for the plan or the
// credit, and a 404 everywhere the app may not point to it.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/cloud/billing')>()), BILLING_ENABLED: true }))
vi.mock('@rerun/cloud/billing.server', async importOriginal => ({ ...(await importOriginal<object>()), storeWebCheckoutUrl: (await import('@/ee/services/store-billing/web-checkout')).storeWebCheckoutUrl }))

const US = { [STOREFRONT_HEADER]: 'USA' }

async function linkOf(res: Response) {
    const { url } = (await expectContract(mobileApi.getStoreWebCheckout, res)) as StoreWebCheckout
    const token = new URL(url).pathname.split('/go/')[1] ?? ''
    return { url, link: verifyActionLinkToken(decodeURIComponent(token)) }
}

describe('The web checkout from the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret')
        state.db = fakeSupabase(tableResolver({}))
        state.ctx = contractContext(state.db, { workspace: { ...CONTRACT_WORKSPACE, subscription_status: null, billing_provider: null } })
    })
    afterEach(() => vi.unstubAllEnvs())

    it('hands the App Store of the United States a signed link to the plan checkout, and one to the credit packs', async () => {
        const { GET } = await import('@/app/api/v1/billing/store/web-checkout/route')

        const plan = await linkOf(await callRoute(GET, mobileApi.getStoreWebCheckout, { query: { target: 'plan' }, headers: US }))
        expect(plan.link).toMatchObject({ action: 'checkout', userId: 'user-ada', workspaceId: 7 })

        const credit = await linkOf(await callRoute(GET, mobileApi.getStoreWebCheckout, { query: { target: 'credit' }, headers: US }))
        expect(credit.link).toMatchObject({ action: 'credit', userId: 'user-ada', workspaceId: 7 })
    })

    it('answers 404 outside the United States, and to a build that names no storefront', async () => {
        const { GET } = await import('@/app/api/v1/billing/store/web-checkout/route')
        await expectContract(mobileApi.getStoreWebCheckout, await callRoute(GET, mobileApi.getStoreWebCheckout, { query: { target: 'plan' }, headers: { [STOREFRONT_HEADER]: 'FRA' } }), 404)
        await expectContract(mobileApi.getStoreWebCheckout, await callRoute(GET, mobileApi.getStoreWebCheckout, { query: { target: 'credit' } }), 404)
    })

    it('answers 404 on Google Play until the external offers are switched on', async () => {
        const { GET } = await import('@/app/api/v1/billing/store/web-checkout/route')
        const android = { query: { target: 'plan' as const }, headers: US, client: 'android/1.0.0 (60)' }
        await expectContract(mobileApi.getStoreWebCheckout, await callRoute(GET, mobileApi.getStoreWebCheckout, android), 404)

        vi.stubEnv('GOOGLE_PLAY_EXTERNAL_LINKS', 'on')
        expect((await linkOf(await callRoute(GET, mobileApi.getStoreWebCheckout, android))).link).toMatchObject({ action: 'checkout' })
    })

    it('never sells a second plan to one the store bills, and still sells it credit', async () => {
        const { GET } = await import('@/app/api/v1/billing/store/web-checkout/route')
        state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, subscription_status: 'trialing', billing_provider: 'apple' } })

        await expectContract(mobileApi.getStoreWebCheckout, await callRoute(GET, mobileApi.getStoreWebCheckout, { query: { target: 'plan' }, headers: US }), 404)
        expect((await linkOf(await callRoute(GET, mobileApi.getStoreWebCheckout, { query: { target: 'credit' }, headers: US }))).link).toMatchObject({ action: 'credit' })
    })
})
