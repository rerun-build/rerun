import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET as lifetimeCheckout } from '@/app/(ee)/api/public/lifetime/checkout/route'
import { GET as partnerOfferCheckout } from '@/app/(ee)/api/public/offer/[partner]/checkout/route'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { startAppTrial } from '@/app/api/v1/onboarding/_lib/start-trial'
import { runActionLinkAction } from '@/ee/actions/action-link.actions'
import { buyCreditAction, changeLifetimeMachineAction, changePlanAction, changePlanCurrencyAction, createPlanCardSetupAction, createPlanCheckoutAction, startTrialAction } from '@/ee/actions/billing.actions'
import { buyAppsPackAction, requestAppsPackAction } from '@/ee/actions/organization-apps.actions'
import { changeOrganizationCurrencyAction, changeOrganizationSeatsAction, keepOrganizationSeatsAction, renewOrganizationAction, saveAutoTopUpAction } from '@/ee/actions/organization-billing.actions'
import { startPlanCheckoutAction } from '@/ee/actions/organization-start.actions'
import { buyOrganizationCreditAction } from '@/ee/actions/organization.actions'
import { refuseWithoutBilling } from '@/ee/lib/billing/selling'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getAuthUser, getServerSession, getSessionIdentity } from '@/supabase/session/getServerSession'
import { STOREFRONT_HEADER } from '@rerun/contracts'

const mocks = vi.hoisted(() => ({ stripeTouched: vi.fn() }))
// The admin of a workspace with no plan, calling the mobile app's store routes.
const caller = vi.hoisted(() => ({ userId: 'user-1', userEmail: 'ada@example.com', authUser: { id: 'user-1' }, workspace: { id: 7, plan: null, subscription_status: null, organization_id: null, billing_provider: null }, role: 'admin', boxScope: 'all', supabase: {} }))

// The self-hosted side of every switch, with or without cloud/ in the checkout.
vi.mock('@rerun/cloud/billing', () => vi.importActual('@/cloud-oss/billing'))
vi.mock('@rerun/cloud/organizations', () => vi.importActual('@/cloud-oss/organizations'))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()),
    stripe: new Proxy(
        {},
        {
            get(_, resource) {
                mocks.stripeTouched(String(resource))
                throw new Error(`stripe.${String(resource)}`)
            },
        },
    ),
}))
vi.mock('@/supabase/session/getServerSession')
vi.mock('@/supabase/serviceRole')
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()), requireWorkspaceContext: async () => caller }))
vi.mock('@/lib/workspace/features.server', () => ({ assertContextNeeds: async () => {} }))

const SELECTION = { quantities: { linkedin_slot: 0, whatsapp_slot: 1, storage_pack: 0 }, interval: 'monthly' } as const
const REQUEST_ID = '00000000-0000-4000-8000-000000000001'

function startForm(): FormData {
    const form = new FormData()
    form.set('client', JSON.stringify({ name: 'Globex', invites: [], region: null, aiData: null, aiProfileId: null }))
    form.set('workspaces', '5')
    form.set('trial', 'true')
    return form
}

const SALES: [string, () => Promise<unknown>][] = [
    ['a plan through its Checkout', () => createPlanCheckoutAction(SELECTION, 'eur')],
    ['a plan through the card form', () => createPlanCardSetupAction()],
    ['a plan change', () => changePlanAction(SELECTION)],
    ['a plan in another currency', () => changePlanCurrencyAction('eur')],
    ['a trial', () => startTrialAction()],
    ['a pack of Rerun credit', () => buyCreditAction(1, 'eur')],
    ['a machine size of a lifetime workspace', () => changeLifetimeMachineAction({ machineSize: 'medium', storagePacks: 0 }, REQUEST_ID, 'eur')],
    ['the plan of an organization', () => startPlanCheckoutAction(startForm())],
    ['the renewal of an organization', () => renewOrganizationAction(3, 'eur')],
    ['an organization in another currency', () => changeOrganizationCurrencyAction('eur')],
    ['more workspaces for an organization', () => changeOrganizationSeatsAction(4)],
    ['the workspaces an organization was about to give up', () => keepOrganizationSeatsAction()],
    ['workspaces bought automatically', () => saveAutoTopUpAction({ enabled: true, threshold: 2, batch: 5, max: 20 })],
    ['credit for an organization', () => buyOrganizationCreditAction({ dollars: 100 })],
    ["an organization's apps pack", () => buyAppsPackAction('pack', 'monthly', 'eur')],
    ["an organization's request for its apps pack", () => requestAppsPackAction('pack', 'monthly')],
]

beforeEach(() => {
    vi.clearAllMocks()
})

describe('a self-hosted install', () => {
    it('runs the self-hosted side of @rerun/cloud/billing', () => {
        expect(BILLING_ENABLED).toBe(false)
        expect(refuseWithoutBilling).toThrow(AuthorizationError)
    })

    it.each(SALES)('refuses %s before it reads the caller or reaches Stripe', async (_sale, sell) => {
        await expect(sell()).resolves.toMatchObject({ ok: false })
        expect(mocks.stripeTouched).not.toHaveBeenCalled()
        for (const read of [getServerSession, getSessionIdentity, getAuthUser, createServiceRoleClient]) expect(read).not.toHaveBeenCalled()
    })

    it('sends the signed link of an email home before it reads the caller or reaches Stripe', async () => {
        await expect(runActionLinkAction('a-signed-token')).rejects.toThrow('NEXT_REDIRECT')
        expect(mocks.stripeTouched).not.toHaveBeenCalled()
        for (const read of [getServerSession, getSessionIdentity, getAuthUser, createServiceRoleClient]) expect(read).not.toHaveBeenCalled()
    })

    it('answers the lifetime deal button with a 404', async () => {
        const response = await lifetimeCheckout(new Request('https://app.rerun.test/api/public/lifetime/checkout?from=/lifetime'))
        expect(response.status).toBe(404)
        expect(mocks.stripeTouched).not.toHaveBeenCalled()
    })

    it('answers the partner offer button with a 404', async () => {
        const response = await partnerOfferCheckout(new Request('https://app.rerun.test/api/public/offer/joinsecret/checkout?from=/offer/joinsecret'), { params: Promise.resolve({ partner: 'joinsecret' }) })
        expect(response.status).toBe(404)
        expect(mocks.stripeTouched).not.toHaveBeenCalled()
    })

    it('turns a workspace on from the app without starting a trial on Stripe', async () => {
        const ctx = { workspace: { id: 7, subscription_status: null, organization_id: null } } as never
        expect(await startAppTrial({ req: new Request('https://app.rerun.test', { headers: { 'x-rerun-client': 'ios/200' } }), ctx })).toEqual({ entitled: true })
        expect(mocks.stripeTouched).not.toHaveBeenCalled()
    })

    describe("the mobile app's store routes", () => {
        const segment = { params: Promise.resolve({}) }
        const request = (path: string, init: RequestInit = {}) => new Request(`https://app.rerun.test${path}`, { ...init, headers: { [STOREFRONT_HEADER]: 'USA', 'content-type': 'application/json', ...init.headers } })

        it('apply no purchase a store hands over, before reading anything', async () => {
            const { POST } = await import('@/app/api/v1/billing/store/purchases/route')
            const response = await POST(request('/api/v1/billing/store/purchases', { method: 'POST', body: JSON.stringify({ store: 'apple', jws: 'a.b.c' }) }), segment)
            expect(response.status).toBe(404)
            expect(mocks.stripeTouched).not.toHaveBeenCalled()
            expect(createServiceRoleClient).not.toHaveBeenCalled()
        })

        it('tell the app nothing is sold through its store', async () => {
            const { GET } = await import('@/app/api/v1/billing/store/route')
            const response = await GET(request('/api/v1/billing/store'), segment)
            expect(response.status).toBe(200)
            expect(await response.json()).toMatchObject({ sold: false, webCheckout: false })
            expect(mocks.stripeTouched).not.toHaveBeenCalled()
        })

        it('answer the link to the web checkout with a 404, even in the United States', async () => {
            const { GET } = await import('@/app/api/v1/billing/store/web-checkout/route')
            expect((await GET(request('/api/v1/billing/store/web-checkout?target=credit'), segment)).status).toBe(404)
            expect((await GET(request('/api/v1/billing/store/web-checkout?target=plan'), segment)).status).toBe(404)
            expect(mocks.stripeTouched).not.toHaveBeenCalled()
        })
    })
})
