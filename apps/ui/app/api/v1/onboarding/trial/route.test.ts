import { beforeEach, describe, expect, it, vi } from 'vitest'

const startCardlessTrial = vi.fn()
const mergeForeman = vi.fn()
const workspace = { id: 7, subscription_status: null as string | null }
const billing = vi.hoisted(() => ({ enabled: true }))
const store = vi.hoisted(() => ({ sells: false, buildBuys: false }))

vi.mock('@rerun/cloud/billing', async () => ({
    ...(await vi.importActual<typeof import('@/ee/lib/billing/entitlement')>('@/ee/lib/billing/entitlement')),
    ...(await vi.importActual<typeof import('@/ee/lib/billing/plans')>('@/ee/lib/billing/plans')),
    get BILLING_ENABLED() {
        return billing.enabled
    },
}))
vi.mock('@/ee/services/billing', () => ({
    ENGINE_WAITLIST_MESSAGE: 'Every machine is taken right now.',
    startCardlessTrial: (...args: unknown[]) => startCardlessTrial(...args),
}))
vi.mock('@/ee/lib/billing/store/catalog', () => ({ storeSells: () => store.sells }))
vi.mock('@/app/api/v1/_lib/legacy-client', () => ({ clientBuysInStore: () => store.buildBuys }))
vi.mock('@/lib/foreman/profile', () => ({ mergeForeman: (...args: unknown[]) => mergeForeman(...args) }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: async () => ({ userId: 'user-1', authUser: { id: 'user-1' }, workspace, role: 'admin', supabase: {} }),
}))

const { POST } = await import('./route')

const segment = { params: Promise.resolve({}) }
const request = (client?: string) => new Request('https://app.rerun.build/api/v1/onboarding/trial', { method: 'POST', headers: client ? { 'x-rerun-client': client } : {} })

describe('POST /api/v1/onboarding/trial', () => {
    beforeEach(() => {
        workspace.subscription_status = null
        billing.enabled = true
        store.sells = false
        store.buildBuys = false
        startCardlessTrial.mockReset().mockResolvedValue(true)
        mergeForeman.mockReset().mockResolvedValue({})
    })

    it('starts the trial as the app, and marks it so the trial test leaves it out', async () => {
        expect(await (await POST(request(), segment)).json()).toEqual({ entitled: true })
        expect(startCardlessTrial).toHaveBeenCalledWith('ios')
        expect(mergeForeman).toHaveBeenCalledWith(expect.anything(), { trialStartedIn: 'ios' })
    })

    it.each([
        ['ios/1.4.0 (41)', 'ios'],
        ['android/1.0.0 (3)', 'android'],
    ])('starts it as the platform of %s', async (client, platform) => {
        expect(await (await POST(request(client), segment)).json()).toEqual({ entitled: true })
        expect(startCardlessTrial).toHaveBeenCalledWith(platform)
        expect(mergeForeman).toHaveBeenCalledWith(expect.anything(), { trialStartedIn: platform })
    })

    it('marks nothing for a workspace that was already on', async () => {
        workspace.subscription_status = 'trialing'
        expect(await (await POST(request(), segment)).json()).toEqual({ entitled: true })
        expect(mergeForeman).not.toHaveBeenCalled()
    })

    it('answers false for a spent trial, which only the web can take further', async () => {
        startCardlessTrial.mockResolvedValue(false)
        expect(await (await POST(request(), segment)).json()).toEqual({ entitled: false })
        expect(mergeForeman).not.toHaveBeenCalled()
    })

    it('answers that the workspace is on where nothing is sold, without asking for a trial', async () => {
        billing.enabled = false
        expect(await (await POST(request(), segment)).json()).toEqual({ entitled: true })
        expect(startCardlessTrial).not.toHaveBeenCalled()
        expect(mergeForeman).not.toHaveBeenCalled()
    })

    it('says why when every machine is taken', async () => {
        startCardlessTrial.mockRejectedValue(new Error('Every machine is taken right now.'))
        const res = await POST(request(), segment)
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({ error: 'Every machine is taken right now.', code: 'engineWaitlist' })
    })

    describe('where the store sells the plan', () => {
        beforeEach(() => {
            store.sells = true
        })

        it('sends a build that sells to its paywall, without a trial of its own', async () => {
            store.buildBuys = true
            expect(await (await POST(request('ios/1.9.0 (95)'), segment)).json()).toEqual({ entitled: false, purchaseRequired: true })
            expect(startCardlessTrial).not.toHaveBeenCalled()
            expect(mergeForeman).not.toHaveBeenCalled()
        })

        it('keeps the trial without a card for a build too old to sell', async () => {
            expect(await (await POST(request('android/1.0.0 (3)'), segment)).json()).toEqual({ entitled: true })
            expect(startCardlessTrial).toHaveBeenCalledWith('android')
        })

        it('leaves a workspace already on as it is', async () => {
            store.buildBuys = true
            workspace.subscription_status = 'active'
            expect(await (await POST(request('ios/1.9.0 (95)'), segment)).json()).toEqual({ entitled: true })
            expect(mergeForeman).not.toHaveBeenCalled()
        })

        it('changes nothing where nothing is sold', async () => {
            billing.enabled = false
            store.buildBuys = true
            expect(await (await POST(request('ios/1.9.0 (95)'), segment)).json()).toEqual({ entitled: true })
        })
    })
})
