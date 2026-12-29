import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ verifyCaptcha: vi.fn(), ensureEmailAccount: vi.fn(), claimEmailCodeAsk: vi.fn(), getUser: vi.fn(), site: { kind: 'rerun' } as Record<string, unknown>, askInvitedSignInCode: vi.fn(), resend: vi.fn(), signInWithOrganizationPassword: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn() }))

vi.mock('next/headers', () => ({
    headers: async () => new Headers({ 'x-real-ip': '203.0.113.7', 'user-agent': 'Mozilla/5.0' }),
}))
vi.mock('@/lib/auth/captcha', () => ({ verifyCaptcha: mocks.verifyCaptcha }))
vi.mock('@/app/api/_services/email-sign-up.service', () => ({ ensureEmailAccount: mocks.ensureEmailAccount, claimEmailCodeAsk: mocks.claimEmailCodeAsk }))
vi.mock('@/app/api/_services/sign-in-code.service', () => ({ resendSignInCodeIfLive: mocks.resend }))
vi.mock('@/lib/brand/request-site', () => ({ requestSite: async () => mocks.site, isRerunHost: async () => mocks.site.kind === 'rerun' }))
vi.mock('@rerun/cloud/organizations.server', () => ({ askInvitedSignInCode: mocks.askInvitedSignInCode, signInWithOrganizationPassword: mocks.signInWithOrganizationPassword }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'fr' }))
vi.mock('@/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser, signInWithPassword: mocks.signInWithPassword, signOut: mocks.signOut } }) }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const { askInvitedCode, prepareEmailSignIn, resendLiveSignInCode, signInWithPasswordAction } = await import('./actions')

beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyCaptcha.mockResolvedValue(true)
    mocks.ensureEmailAccount.mockResolvedValue({ ok: true, created: true })
    mocks.claimEmailCodeAsk.mockResolvedValue(true)
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    mocks.site = { kind: 'rerun' }
    mocks.askInvitedSignInCode.mockResolvedValue('asked')
    mocks.signOut.mockResolvedValue({ error: null })
    mocks.signInWithPassword.mockResolvedValue({ data: { user: { id: 'user-1' }, session: { access_token: 'token' } }, error: null })
    mocks.signInWithOrganizationPassword.mockImplementation(async (_ask: unknown, grant: () => Promise<unknown>) => {
        const granted = await grant()
        return granted === 'throttled' ? 'too_many' : granted ? 'signed_in' : 'wrong'
    })
})

describe('prepareEmailSignIn', () => {
    it('opens the account of a normalized address, for the caller behind the edge', async () => {
        expect(await prepareEmailSignIn({ email: '  Ada@Example.com ', captcha: { provider: 'turnstile', token: 'token' } })).toEqual({ ok: true, created: true })

        expect(mocks.verifyCaptcha).toHaveBeenCalledWith({ provider: 'turnstile', token: 'token' }, expect.any(Headers))
        expect(mocks.ensureEmailAccount).toHaveBeenCalledWith('ada@example.com', '203.0.113.7')
    })

    it('refuses a visitor the robot check turned away, before anything is created', async () => {
        mocks.verifyCaptcha.mockResolvedValue(false)

        expect(await prepareEmailSignIn({ email: 'ada@example.com' })).toEqual({ ok: false, reason: 'captcha_failed', error: 'We could not confirm you are not a robot. Try again.', code: 'captchaFailed' })
        expect(mocks.ensureEmailAccount).not.toHaveBeenCalled()
    })

    it('refuses what is not an email', async () => {
        expect(await prepareEmailSignIn({ email: 'not-an-email', captcha: { provider: 'turnstile', token: 'token' } })).toMatchObject({ ok: false, reason: 'invalid_email' })
        expect(mocks.verifyCaptcha).not.toHaveBeenCalled()
    })

    it('says a blocked domain is not accepted, in the words the hook uses', async () => {
        mocks.ensureEmailAccount.mockResolvedValue({ ok: false, error: 'blocked_domain' })

        expect(await prepareEmailSignIn({ email: 'someone@blocked.example', captcha: { provider: 'turnstile', token: 'token' } })).toEqual({ ok: false, reason: 'blocked_domain', error: 'This email domain is not accepted. Use another address.', code: 'emailDomainBlocked' })
    })

    it('passes a held-back caller on', async () => {
        mocks.ensureEmailAccount.mockResolvedValue({ ok: false, error: 'too_many' })

        expect(await prepareEmailSignIn({ email: 'ada@example.com', captcha: { provider: 'turnstile', token: 'token' } })).toMatchObject({ ok: false, reason: 'too_many' })
    })

    it('holds back a network that asked for too many codes, before any account is opened', async () => {
        mocks.claimEmailCodeAsk.mockResolvedValue(false)

        expect(await prepareEmailSignIn({ email: 'ada@example.com', captcha: { provider: 'turnstile', token: 'token' } })).toEqual({ ok: false, reason: 'too_many_codes', error: 'Too many codes were asked from your network. Try again later.', code: 'tooManyCodesFromNetwork' })
        expect(mocks.claimEmailCodeAsk).toHaveBeenCalledWith('203.0.113.7')
        expect(mocks.ensureEmailAccount).not.toHaveBeenCalled()
    })
})

describe('on an organization’s address', () => {
    const BRAND = { organizationId: 'org-n', name: 'Nordlys' }
    beforeEach(() => {
        mocks.site = { kind: 'organization', organizationId: 'org-n', suspended: false, brand: BRAND }
    })

    it('opens no account and mails no code by the way Rerun’s address does', async () => {
        expect(await prepareEmailSignIn({ email: 'ada@example.com', captcha: { provider: 'turnstile', token: 'token' } })).toMatchObject({ ok: false, reason: 'unavailable' })
        expect(await resendLiveSignInCode('ada@example.com')).toEqual({ resent: false, held: false })
        expect(mocks.ensureEmailAccount).not.toHaveBeenCalled()
        expect(mocks.verifyCaptcha).not.toHaveBeenCalled()
        expect(mocks.resend).not.toHaveBeenCalled()
    })

    it('asks for a code by invitation, for a normalized address, from the caller behind the edge, in their language', async () => {
        expect(await askInvitedCode('  Ada@Example.com ')).toEqual({ ok: true })
        expect(mocks.askInvitedSignInCode).toHaveBeenCalledExactlyOnceWith({ organizationId: 'org-n', brand: BRAND, email: 'ada@example.com', ip: '203.0.113.7', locale: 'fr' })
        expect(mocks.verifyCaptcha).not.toHaveBeenCalled()
    })

    it('says too many, and refuses what is not an email', async () => {
        mocks.askInvitedSignInCode.mockResolvedValue('too_many')
        expect(await askInvitedCode('ada@example.com')).toMatchObject({ ok: false, reason: 'too_many_codes' })
        expect(await askInvitedCode('not-an-email')).toMatchObject({ ok: false, reason: 'invalid_email' })
    })

    it('does not exist on Rerun’s address nor on a suspended organization’s', async () => {
        for (const site of [{ kind: 'rerun' }, { kind: 'organization', organizationId: 'org-n', suspended: true, brand: BRAND }]) {
            mocks.site = site
            expect(await askInvitedCode('ada@example.com')).toMatchObject({ ok: false, reason: 'unavailable' })
        }
        expect(mocks.askInvitedSignInCode).not.toHaveBeenCalled()
    })
})

describe('signInWithPasswordAction', () => {
    const ORGANIZATION = { kind: 'organization', organizationId: 'org-1', suspended: false, brand: {} }

    it('signs in through the organization, with the address normalized and the caller behind the edge', async () => {
        mocks.site = ORGANIZATION
        expect(await signInWithPasswordAction(' Ada@Example.com ', 'northwind2027')).toBeNull()
        expect(mocks.signInWithOrganizationPassword).toHaveBeenCalledWith({ organizationId: 'org-1', email: 'ada@example.com', ip: '203.0.113.7' }, expect.any(Function))
        expect(mocks.signInWithPassword).toHaveBeenCalledWith({ email: 'ada@example.com', password: 'northwind2027' })
        expect(mocks.signOut).not.toHaveBeenCalled()
    })

    it('takes away the cookies of a session the organization refused', async () => {
        mocks.site = ORGANIZATION
        mocks.signInWithOrganizationPassword.mockImplementation(async (_ask: unknown, grant: () => Promise<unknown>) => (await grant(), 'wrong'))
        expect(await signInWithPasswordAction('ada@example.com', 'northwind2027')).toBe('wrong')
        expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    })

    it('says too many tries apart, Supabase’s own pace included', async () => {
        mocks.site = ORGANIZATION
        mocks.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: { status: 429, message: 'Request rate limit reached' } })
        expect(await signInWithPasswordAction('ada@example.com', 'northwind2027')).toBe('tooManyAttempts')
        mocks.signInWithOrganizationPassword.mockResolvedValue('too_many')
        expect(await signInWithPasswordAction('ada@example.com', 'northwind2027')).toBe('tooManyAttempts')
    })

    it('is refused on Rerun’s own address and on a suspended organization, before any try', async () => {
        expect(await signInWithPasswordAction('ada@example.com', 'northwind2027')).toBe('wrong')
        mocks.site = { ...ORGANIZATION, suspended: true }
        expect(await signInWithPasswordAction('ada@example.com', 'northwind2027')).toBe('wrong')
        expect(mocks.signInWithOrganizationPassword).not.toHaveBeenCalled()
    })
})
