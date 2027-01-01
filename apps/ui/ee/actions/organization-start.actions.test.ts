import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ requireActiveOrganization: vi.fn(), createClient: vi.fn(), createPlanCheckout: vi.fn() }))
vi.mock('@/ee/services/organization-context.service', () => ({ requireActiveOrganization: m.requireActiveOrganization }))
vi.mock('@/ee/services/organization-activation.service', () => ({ createClient: m.createClient, createPlanCheckout: m.createPlanCheckout, createWaitingClient: vi.fn(), readWaitingClient: vi.fn(async () => null) }))
vi.mock('@/ee/services/organization-opening.service', () => ({}))
vi.mock('@/ee/services/organization-signup.service', () => ({}))
vi.mock('@/lib/ads/server-conversions', () => ({ reportRequestConversion: vi.fn() }))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'fr' }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const { createClientAction, startPlanCheckoutAction } = await import('./organization-start.actions')

const PROFILE = '00000000-0000-4000-8000-0000000f0001'
const contextOf = (role: 'owner' | 'admin') => ({ organization: { id: 'org' }, role, supabase: {} })
const form = (aiProfileId: string | null, fields: Record<string, string> = {}) => {
    const data = new FormData()
    for (const [name, value] of Object.entries({ client: JSON.stringify({ name: 'Globex', invites: [], region: null, aiData: null, aiProfileId }), ...fields })) data.append(name, value)
    return data
}

beforeEach(() => {
    vi.clearAllMocks()
    m.createClient.mockResolvedValue({ workspaceId: 9 })
    m.createPlanCheckout.mockResolvedValue({ sessionId: 'cs_new', adConversion: {} })
})

describe('creating a client', () => {
    it('lets a Member create one on the default AI profile, never on another', async () => {
        m.requireActiveOrganization.mockResolvedValue(contextOf('admin'))
        expect(await createClientAction(form(null))).toMatchObject({ ok: true })
        expect(await createClientAction(form(PROFILE))).toMatchObject({ ok: false, code: 'organizationOwnerOnly' })
        expect(m.createClient).toHaveBeenCalledTimes(1)
    })

    it('lets an Admin choose the profile, and writes its workspace in the language of the page', async () => {
        m.requireActiveOrganization.mockResolvedValue(contextOf('owner'))
        await createClientAction(form(PROFILE))
        expect(m.createClient).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ name: 'Globex', aiProfileId: PROFILE, locale: 'fr' }), null)
    })
})

describe('starting the plan with its first client', () => {
    beforeEach(() => m.requireActiveOrganization.mockResolvedValue(contextOf('owner')))

    it('pays in the currency chosen', async () => {
        await startPlanCheckoutAction(form(null, { workspaces: '5', trial: 'true', currency: 'eur' }))
        expect(m.createPlanCheckout).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ workspaces: 5, trial: true, currency: 'eur', client: expect.objectContaining({ locale: 'fr' }) }))
    })

    it.each<Record<string, string>>([{}, { currency: 'gbp' }])('refuses a currency it does not sell in (%j)', async currency => {
        expect(await startPlanCheckoutAction(form(null, { workspaces: '5', trial: 'true', ...currency }))).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(m.createPlanCheckout).not.toHaveBeenCalled()
    })
})
