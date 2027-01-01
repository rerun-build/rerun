// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { DAY, NOW, adminOf, m, resetStoreMocks, row, useStoreDb, workspace } from './store-billing.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { storeProduct } from '@rerun/contracts'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { getStoreBilling } from './view'

const at = (ms: number) => new Date(ms).toISOString()
const IOS_BUILD = 'ios/1.4.0 (120)'
const request = (client = IOS_BUILD) => new Request('https://app.rerun.build/api/v1/billing/store', { headers: { 'x-rerun-client': client } })
const member = (id: number): WorkspaceContext => ({ ...adminOf(id, 'member'), permissions: new Set() }) as unknown as WorkspaceContext
const read = (ctx = adminOf(1), client?: string) => getStoreBilling(request(client), ctx, 'apple', NOW)

beforeEach(() => {
    resetStoreMocks()
    vi.stubEnv('MOBILE_IOS_STORE_BILLING_BUILD', '120')
})

describe('getStoreBilling', () => {
    it('offers the free days to a workspace that never had them, with a token minted once and kept', async () => {
        useStoreDb(workspace(1))
        const first = await read()
        expect(first).toMatchObject({ provider: 'apple', sold: true, plan: { offer: 'trial', reason: null, billedBy: null }, credits: 350, creditTotal: 350, webCheckout: false })
        expect(first.productIds).toContain('rerun.pro.monthly')
        expect(first.productIds).toContain('rerun.credit.10000')
        expect(row(1).store_account_token).toBe(first.accountToken)
        expect((await read()).accountToken).toBe(first.accountToken)
    })

    it('measures the balance against the whole credit of the month and the packs', async () => {
        useStoreDb(workspace(1))
        m.getWorkspaceBudget.mockResolvedValue({ budgetMicros: 10_000_000, usedMicros: 8_000_000, topupMicros: 1_000_000 })
        expect(await read()).toMatchObject({ credits: 300, creditTotal: 1100 })
    })

    it('sells the plan without free days once the trial is spent', async () => {
        useStoreDb(workspace(1, { trial_ends_at: '2026-10-01T00:00:00.000Z', subscription_status: 'canceled' }))
        expect((await read()).plan).toMatchObject({ offer: 'buy', reason: null })
    })

    it.each([
        ['a Stripe plan in force', { billing_provider: 'stripe', stripe_subscription_id: 'sub_1', subscription_status: 'active' }, 'billed_on_web'],
        ['a plan of the other store', { billing_provider: 'google', store_subscription_id: 'token-1', subscription_status: 'active' }, 'other_store'],
        ['its own App Store plan', { billing_provider: 'apple', store_subscription_id: '1', store_product_id: 'rerun.pro.yearly', subscription_status: 'active' }, 'subscribed'],
        ['an organization', { organization_id: 'org-1' }, 'managed'],
        ['a lifetime plan', { plan: 'lifetime' }, 'lifetime_plan'],
        ['a sandbox', { is_sandbox: true }, 'sandbox'],
    ])('sells no plan to a workspace with %s', async (_label, overrides, reason) => {
        useStoreDb(workspace(1, overrides))
        const view = await read()
        expect(view.plan).toMatchObject({ offer: 'none', reason })
        expect(view.productIds).not.toContain('rerun.pro.monthly')
    })

    it('lists the plan a subscriber holds, and that one alone, so Restore purchases finds it', async () => {
        useStoreDb(workspace(1, { billing_provider: 'apple', store_subscription_id: '1', store_product_id: 'rerun.pro.monthly', subscription_status: 'active' }))
        const view = await read()
        expect(view.plan.offer).toBe('none')
        expect(view.productIds.filter(id => storeProduct(id)?.kind === 'plan')).toEqual(['rerun.pro.monthly'])
    })

    const kindsSold = async () => [...new Set((await read()).productIds.map(id => storeProduct(id)?.kind))]

    it('sells a lifetime workspace the accounts of its paid apps and credit, its machine and storage staying on the web', async () => {
        useStoreDb(workspace(1, { plan: 'lifetime', subscription_status: 'active' }))
        const kinds = await kindsSold()
        expect(kinds).toEqual(expect.arrayContaining(['linkedin_slot', 'whatsapp_slot', 'credit']))
        expect(kinds).not.toContain('machine')
        expect(kinds).not.toContain('storage')
    })

    it('sells the restricted lifetime plan credit alone, it has no paid apps', async () => {
        useStoreDb(workspace(1, { plan: 'lifetime_restricted', subscription_status: 'active' }))
        expect(await kindsSold()).toEqual(['credit'])
    })

    it('sells no option to a workspace whose plan is over, which the purchase would refuse', async () => {
        useStoreDb(workspace(1, { subscription_status: 'canceled', trial_ends_at: '2026-10-01T00:00:00.000Z' }))
        expect(await kindsSold()).toEqual(['plan', 'credit'])
    })

    it('sells every option on a running plan, whoever bills it', async () => {
        useStoreDb(workspace(1, { billing_provider: 'stripe', stripe_subscription_id: 'sub_1', subscription_status: 'active' }))
        const kinds = await kindsSold()
        expect(kinds).toEqual(expect.arrayContaining(['linkedin_slot', 'whatsapp_slot', 'machine', 'storage', 'credit']))
    })

    it('says what the store bills and what the workspace holds', async () => {
        const db = useStoreDb(workspace(1, { billing_provider: 'apple', store_subscription_id: '1', store_product_id: 'rerun.pro.yearly', subscription_status: 'active', current_period_end: at(NOW.getTime() + 30 * DAY), machine_size: 'medium', storage_packs: 2 }))
        db.rows('workspace_apps').push({ workspace_id: 1, app_slug: 'linkedin', slots: 2 })
        db.rows('store_purchases').push(
            { workspace_id: 1, provider: 'apple', purchase_id: 'a', product_id: 'rerun.machine.medium', kind: 'machine', expires_at: at(NOW.getTime() + DAY), revoked_at: null },
            { workspace_id: 1, provider: 'apple', purchase_id: 'b', product_id: 'rerun.linkedin.1', kind: 'linkedin_slot', expires_at: at(NOW.getTime() - DAY), revoked_at: null },
            { workspace_id: 1, provider: 'google', purchase_id: 'c', product_id: 'rerun.storage.2', kind: 'storage', expires_at: at(NOW.getTime() + DAY), revoked_at: null },
        )
        const view = await read()
        expect(view.plan).toMatchObject({ billedBy: 'apple', interval: 'yearly', renewsAt: at(NOW.getTime() + 30 * DAY), cancelAt: null })
        expect(view.options).toEqual({ machine: 'medium', storagePacks: 2, linkedinSlots: 2, whatsappSlots: 0, slackSlots: 0, telegramSlots: 0, storeProducts: ['rerun.pro.yearly', 'rerun.machine.medium'] })
    })

    it('hands a member no token, and the reason to ask an admin', async () => {
        useStoreDb(workspace(1))
        const view = await read(member(1))
        expect(view).toMatchObject({ accountToken: null, plan: { offer: 'none', reason: 'member' } })
        expect(row(1).store_account_token).toBeNull()
    })

    it('sells nothing to a build from before the store paywall', async () => {
        useStoreDb(workspace(1))
        expect(await read(adminOf(1), 'ios/1.3.0 (119)')).toMatchObject({ sold: false, accountToken: null, productIds: [], plan: { offer: 'none', reason: 'not_sold' } })
    })

    it('offers the web checkout where the storefront allows it', async () => {
        useStoreDb(workspace(1))
        m.storeWebCheckoutAllowed.mockReturnValue(true)
        expect((await read()).webCheckout).toBe(true)
        expect(m.storeWebCheckoutAllowed).toHaveBeenCalledWith(expect.any(Request), 'apple')
    })
})
