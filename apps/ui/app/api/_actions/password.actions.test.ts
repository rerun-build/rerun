import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    account: { id: 'user-1', email: 'ada@acme.test', is_anonymous: false } as Record<string, unknown> | null,
    organizationId: 'org-1' as string | null,
    passwordOfAccount: vi.fn(),
    setOrganizationPassword: vi.fn(),
    updateUser: vi.fn(),
}))
vi.mock('@/supabase/server', () => ({ createClient: async () => ({ auth: { updateUser: mocks.updateUser } }) }))
vi.mock('@/supabase/session/getServerSession', () => ({ getAuthUser: async () => mocks.account }))
vi.mock('@/lib/brand/request-site', () => ({ hostOrganizationId: async () => mocks.organizationId }))
vi.mock('@rerun/cloud/organizations.server', () => ({ passwordOfAccount: mocks.passwordOfAccount, setOrganizationPassword: mocks.setOrganizationPassword }))

const { getPasswordAction, savePasswordAction } = await import('./password.actions')

beforeEach(() => {
    vi.clearAllMocks()
    mocks.account = { id: 'user-1', email: 'ada@acme.test', is_anonymous: false }
    mocks.organizationId = 'org-1'
    mocks.passwordOfAccount.mockResolvedValue({ setAt: null })
    mocks.setOrganizationPassword.mockImplementation(async (_account, _organizationId, password, write) => (await write(password)) ?? 'saved')
    mocks.updateUser.mockResolvedValue({ data: {}, error: null })
})

describe('getPasswordAction', () => {
    it('reads the password of the account on its organization’s address', async () => {
        expect(await getPasswordAction()).toEqual({ ok: true, password: { setAt: null } })
        expect(mocks.passwordOfAccount).toHaveBeenCalledWith(mocks.account, 'org-1')
    })

    it('has none on Rerun’s own address', async () => {
        mocks.organizationId = null
        expect(await getPasswordAction()).toEqual({ ok: true, password: null })
        expect(mocks.passwordOfAccount).not.toHaveBeenCalled()
    })

    it('asks for a settled session', async () => {
        mocks.account = null
        expect(await getPasswordAction()).toMatchObject({ ok: false, code: 'signInToEditAccount' })
    })
})

describe('savePasswordAction', () => {
    it('saves it for the organization of the address', async () => {
        expect(await savePasswordAction('northwind2027')).toEqual({ ok: true })
        expect(mocks.setOrganizationPassword).toHaveBeenCalledWith(mocks.account, 'org-1', 'northwind2027', expect.any(Function))
        // With the session's own client, which Supabase keeps signed in; the service role would close it.
        expect(mocks.updateUser).toHaveBeenCalledWith({ password: 'northwind2027' })
    })

    it('refuses one too short or too long, before anything is written', async () => {
        expect(await savePasswordAction('short')).toMatchObject({ ok: false, code: 'passwordTooShort' })
        expect(await savePasswordAction('x'.repeat(73))).toMatchObject({ ok: false, code: 'passwordTooLong' })
        expect(mocks.setOrganizationPassword).not.toHaveBeenCalled()
    })

    it('refuses where the organization keeps passwords from this account', async () => {
        mocks.setOrganizationPassword.mockResolvedValue('unavailable')
        expect(await savePasswordAction('northwind2027')).toMatchObject({ ok: false, code: 'featureUnavailable' })
    })

    it('says what Supabase turned down in the password', async () => {
        mocks.updateUser.mockResolvedValue({ data: {}, error: { code: 'same_password', message: 'New password should be different from the old password.' } })
        expect(await savePasswordAction('northwind2027')).toMatchObject({ ok: false, code: 'passwordSame' })
        mocks.updateUser.mockResolvedValue({ data: {}, error: { code: 'weak_password', message: 'Password is known to be weak.' } })
        expect(await savePasswordAction('northwind2027')).toMatchObject({ ok: false, code: 'passwordWeak' })
        mocks.updateUser.mockResolvedValue({ data: {}, error: { code: 'reauthentication_needed', message: 'Password update requires reauthentication.' } })
        expect(await savePasswordAction('northwind2027')).toMatchObject({ ok: false, code: 'signInAgainToChangePassword' })
    })

    it('refuses outside an organization’s address and without a settled session', async () => {
        mocks.organizationId = null
        expect(await savePasswordAction('northwind2027')).toMatchObject({ ok: false, code: 'featureUnavailable' })
        mocks.account = null
        expect(await savePasswordAction('northwind2027')).toMatchObject({ ok: false, code: 'signInToEditAccount' })
    })
})
