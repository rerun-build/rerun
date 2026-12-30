import { STOREFRONT_HEADER } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const billing = vi.hoisted(() => ({ enabled: true }))
const workspace = vi.hoisted(() => ({ current: {} as Record<string, unknown> }))

vi.mock('@rerun/cloud/billing', async importOriginal => ({
    ...(await importOriginal<typeof import('@rerun/cloud/billing')>()),
    get BILLING_ENABLED() {
        return billing.enabled
    },
}))
vi.mock('@rerun/cloud/billing.server', async importOriginal => ({ ...(await importOriginal<object>()), storeWebCheckoutUrl: (await import('@/ee/services/store-billing/web-checkout')).storeWebCheckoutUrl }))
vi.mock('@/app/api/_auth/permissions', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/permissions')>()),
    requirePermission: async () => ({ userId: 'user-1', authUser: { id: 'user-1' }, workspace: workspace.current, role: 'admin', supabase: {} }),
}))
vi.mock('@/lib/workspace/features.server', () => ({ assertContextNeeds: async () => {} }))

const { GET } = await import('./route')

const segment = { params: Promise.resolve({}) }
const call = (target: 'plan' | 'credit') => GET(new Request(`https://app.rerun.build/api/v1/billing/store/web-checkout?target=${target}`, { headers: { 'x-rerun-client': 'ios/1.9.0 (95)', [STOREFRONT_HEADER]: 'USA' } }), segment)

describe('GET /api/v1/billing/store/web-checkout', () => {
    beforeEach(() => {
        billing.enabled = true
        workspace.current = { id: 7, plan: 'base', subscription_status: null, billing_provider: null, organization_id: null }
        vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret')
    })
    afterEach(() => vi.unstubAllEnvs())

    it('hands a US build the signed link of its workspace', async () => {
        const res = await call('credit')
        expect(res.status).toBe(200)
        expect((await res.json()).url).toMatch(/\/go\/[\w-]+\.[\w-]+$/)
    })

    it('sells nothing where nothing is sold', async () => {
        billing.enabled = false
        expect((await call('plan')).status).toBe(404)
    })

    it('sells nothing to a workspace an organization runs, nor to a lifetime deal', async () => {
        workspace.current = { ...workspace.current, organization_id: 'org-1' }
        expect((await call('credit')).status).toBe(404)
        workspace.current = { ...workspace.current, organization_id: null, plan: 'lifetime', subscription_status: 'active' }
        expect((await call('credit')).status).toBe(404)
    })
})
