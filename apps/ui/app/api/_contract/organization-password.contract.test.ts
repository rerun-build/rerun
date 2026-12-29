import { mobileApi, signInRefusalSchema } from '@rerun/contracts'
import type { Session, SupabaseClient, User } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Database } from '@/app/api/database.types'
import { callRoute, expectContract } from '@/test/mobile-contract'
import { fakeSupabase } from '@/test/supabase-fake'

type Auth = SupabaseClient<Database>['auth']

// The app's sign-in by password on an organization's server (RER-1878). What Rerun Cloud decides
// (whether the password may still be held, how many tries are left) and the Supabase auth server are
// replaced: what is checked is what the app reads back.
const state = vi.hoisted(() => ({
    site: { kind: 'rerun' } as Record<string, unknown>,
    signInWithOrganizationPassword: vi.fn<typeof import('@rerun/cloud/organizations.server').signInWithOrganizationPassword>(),
    setOrganizationPassword: vi.fn<typeof import('@rerun/cloud/organizations.server').setOrganizationPassword>(),
    verifyOtp: vi.fn<Auth['verifyOtp']>(),
    signInWithPassword: vi.fn<Auth['signInWithPassword']>(),
    updateUser: vi.fn<Auth['updateUser']>(),
}))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => fakeSupabase(table => (table === 'rpc:claim_email_sign_up' ? { data: true } : undefined)).client }))
vi.mock('@/supabase/server', () => ({ createSessionlessClient: () => ({ auth: { verifyOtp: state.verifyOtp, signInWithPassword: state.signInWithPassword, updateUser: state.updateUser } }) }))
vi.mock('@/lib/brand/request-site', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/brand/request-site')>()), requestSite: async () => state.site }))
vi.mock('@rerun/cloud/organizations.server', async importOriginal => ({
    ...(await importOriginal<typeof import('@rerun/cloud/organizations.server')>()),
    signInWithOrganizationPassword: state.signInWithOrganizationPassword,
    setOrganizationPassword: state.setOrganizationPassword,
}))

const ada: User = { id: 'user-ada', email: 'ada@atelier-nord.fr', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-11-02T09:00:00.000Z', is_anonymous: false }
const ORGANIZATION_SITE = { kind: 'organization', organizationId: 'org-nordlys', suspended: false, brand: { organizationId: 'org-nordlys', name: 'Nordlys' }, defaultOrigin: null }
const HANDED_SESSION = { accessToken: 'eyJhbGciOiJIUzI1NiJ9.access', refreshToken: 'r3fr35h-t0k3n' }

function openedSession(user: User): Awaited<ReturnType<Auth['verifyOtp']>> {
    const session: Session = { access_token: HANDED_SESSION.accessToken, refresh_token: HANDED_SESSION.refreshToken, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user }
    return { data: { user, session }, error: null }
}

beforeEach(() => {
    state.site = ORGANIZATION_SITE
    state.verifyOtp.mockReset().mockImplementation(async () => openedSession(ada))
    state.signInWithPassword.mockReset().mockImplementation(async () => openedSession(ada) as Awaited<ReturnType<Auth['signInWithPassword']>>)
    state.updateUser.mockReset().mockResolvedValue({ data: { user: ada }, error: null } as Awaited<ReturnType<Auth['updateUser']>>)
    state.signInWithOrganizationPassword.mockReset().mockImplementation(async (_ask, grant) => {
        const granted = await grant()
        return granted === 'throttled' ? 'too_many' : granted ? 'signed_in' : 'wrong'
    })
    state.setOrganizationPassword.mockReset().mockImplementation(async (_user, _organizationId, password, write) => (await write(password)) ?? 'saved')
})

describe('POST /api/v1/auth/password/session', () => {
    const typed = { email: ' Ada@Atelier-Nord.fr ', password: 'northwind2027' }

    it('opens the session it allows and hands it over', async () => {
        const { POST } = await import('@/app/api/v1/auth/password/session/route')
        expect(await expectContract(mobileApi.signInWithPassword, await callRoute(POST, mobileApi.signInWithPassword, { body: typed }))).toEqual({ session: HANDED_SESSION })
        expect(state.signInWithOrganizationPassword).toHaveBeenCalledWith({ organizationId: 'org-nordlys', email: 'ada@atelier-nord.fr', ip: expect.any(String) }, expect.any(Function))
        expect(state.signInWithPassword).toHaveBeenCalledWith({ email: 'ada@atelier-nord.fr', password: 'northwind2027' })
    })

    it('answers 400 for a wrong password, and 429 once too many were tried', async () => {
        const { POST } = await import('@/app/api/v1/auth/password/session/route')
        state.signInWithOrganizationPassword.mockResolvedValueOnce('wrong')
        const wrong = await callRoute(POST, mobileApi.signInWithPassword, { body: typed })
        expect(wrong.status).toBe(400)
        expect(await expectContract(mobileApi.signInWithPassword, wrong, 400)).toMatchObject({ reason: 'wrong_password' })
        state.signInWithOrganizationPassword.mockResolvedValueOnce('too_many')
        const many = await callRoute(POST, mobileApi.signInWithPassword, { body: typed })
        expect(many.status).toBe(429)
        expect(signInRefusalSchema.parse(await expectContract(mobileApi.signInWithPassword, many, 429))).toMatchObject({ reason: 'too_many' })
    })

    it('answers 429 when Supabase’s own pace refuses the try, never a wrong password', async () => {
        state.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: { status: 429, message: 'Request rate limit reached' } } as never)
        const { POST } = await import('@/app/api/v1/auth/password/session/route')
        const res = await callRoute(POST, mobileApi.signInWithPassword, { body: typed })
        expect(res.status).toBe(429)
        expect(await expectContract(mobileApi.signInWithPassword, res, 429)).toMatchObject({ reason: 'too_many' })
    })

    it('is not a way in on Rerun’s own address', async () => {
        state.site = { kind: 'rerun' }
        const { POST } = await import('@/app/api/v1/auth/password/session/route')
        expect((await callRoute(POST, mobileApi.signInWithPassword, { body: typed })).status).toBe(404)
        expect(state.signInWithOrganizationPassword).not.toHaveBeenCalled()
    })
})

describe('POST /api/v1/auth/password/reset', () => {
    const reset = { email: 'ada@atelier-nord.fr', code: '123456', password: 'northwind2027' }

    it('sets a forgotten password from the code, then hands the session over', async () => {
        const { POST } = await import('@/app/api/v1/auth/password/reset/route')
        const res = await callRoute(POST, mobileApi.resetPassword, { body: reset })
        expect(await expectContract(mobileApi.resetPassword, res)).toEqual({ saved: true, session: HANDED_SESSION })
        expect(state.verifyOtp).toHaveBeenCalledWith({ email: 'ada@atelier-nord.fr', token: '123456', type: 'email' })
        expect(state.setOrganizationPassword).toHaveBeenCalledWith(ada, 'org-nordlys', 'northwind2027', expect.any(Function))
        expect(state.updateUser).toHaveBeenCalledWith({ password: 'northwind2027' })
    })

    it('opens the session of an account with a second step and leaves its password for after', async () => {
        state.verifyOtp.mockImplementation(async () => openedSession({ ...ada, app_metadata: { provider: 'email', two_step: true } }))
        const { POST } = await import('@/app/api/v1/auth/password/reset/route')
        const res = await callRoute(POST, mobileApi.resetPassword, { body: reset })
        expect(await expectContract(mobileApi.resetPassword, res)).toMatchObject({ saved: false })
        expect(state.setOrganizationPassword).not.toHaveBeenCalled()
    })

    it('lets in an account whose password could not be saved, and says why', async () => {
        const { POST } = await import('@/app/api/v1/auth/password/reset/route')
        state.setOrganizationPassword.mockResolvedValueOnce('unavailable')
        expect(await expectContract(mobileApi.resetPassword, await callRoute(POST, mobileApi.resetPassword, { body: reset }))).toEqual({ saved: false, reason: 'unavailable', session: HANDED_SESSION })
        state.updateUser.mockResolvedValueOnce({ data: { user: null }, error: { code: 'weak_password', message: 'Password is known to be weak.' } } as never)
        expect(await expectContract(mobileApi.resetPassword, await callRoute(POST, mobileApi.resetPassword, { body: reset }))).toEqual({ saved: false, reason: 'weak_password', session: HANDED_SESSION })
    })

    it('answers 429 when Supabase’s own pace refuses the code', async () => {
        state.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { status: 429, message: 'Request rate limit reached' } } as never)
        const { POST } = await import('@/app/api/v1/auth/password/reset/route')
        const res = await callRoute(POST, mobileApi.resetPassword, { body: reset })
        expect(res.status).toBe(429)
        expect(await expectContract(mobileApi.resetPassword, res, 429)).toMatchObject({ reason: 'too_many' })
    })

    it('answers 400 for a wrong code, before any password is written', async () => {
        state.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: new Error('expired') } as never)
        const { POST } = await import('@/app/api/v1/auth/password/reset/route')
        const res = await callRoute(POST, mobileApi.resetPassword, { body: { ...reset, code: '000000' } })
        expect(await expectContract(mobileApi.resetPassword, res, 400)).toMatchObject({ reason: 'wrong_code' })
        expect(state.setOrganizationPassword).not.toHaveBeenCalled()
    })
})
