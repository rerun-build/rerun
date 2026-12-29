import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AppError } from '@/lib/i18n/action-error'
import { type ComposioConnectedAccount, deleteConnectedAccount, getAuthConfigScopes, getConnectedAccount, googleAccountEmail, proxyAccountGet } from './client'
import { assertConnectedAccount, connectedAccountName, missingRequestedScopes } from './connected-account'

vi.mock('./client', () => ({ getConnectedAccount: vi.fn(), getAuthConfigScopes: vi.fn(), deleteConnectedAccount: vi.fn(), googleAccountEmail: vi.fn(), proxyAccountGet: vi.fn() }))

const SLIDES_USER = 'user-own'
const SLIDES_AUTH_CONFIG = 'ac_slides'
const EXPECTED = { userId: SLIDES_USER, authConfigId: SLIDES_AUTH_CONFIG }

// A Google Slides connection Composio calls ACTIVE while Google granted the email only.
const PARTIAL_SLIDES: ComposioConnectedAccount = {
    id: 'ca_partial',
    userId: SLIDES_USER,
    authConfigId: SLIDES_AUTH_CONFIG,
    status: 'ACTIVE',
    toolkit: 'googleslides',
    grantedScopes: ['https://www.googleapis.com/auth/userinfo.email', 'openid'],
}
const SLIDES_REQUESTED = ['https://www.googleapis.com/auth/drive', 'https://www.googleapis.com/auth/presentations', 'https://www.googleapis.com/auth/userinfo.email']

const GOOGLE = 'https://www.googleapis.com/auth/'
const GMAIL_FULL_ACCESS = 'https://mail.google.com/'
// What the Gmail auth config asks for: the mail, the identity, and the People API.
const GMAIL_REQUESTED = [
    ...['userinfo.profile', 'userinfo.email', 'contacts.readonly', 'contacts.other.readonly', 'profile.language.read', 'user.addresses.read', 'user.birthday.read', 'user.emails.read', 'user.phonenumbers.read', 'profile.emails.read'].map(scope => `${GOOGLE}${scope}`),
    GMAIL_FULL_ACCESS,
]

async function refusalCode(promise: Promise<unknown>): Promise<string | undefined> {
    const err = await promise.then(
        () => undefined,
        (e: unknown) => e,
    )
    return err instanceof AppError ? err.code : undefined
}

describe('assertConnectedAccount', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.mocked(getAuthConfigScopes).mockResolvedValue(SLIDES_REQUESTED)
        vi.mocked(deleteConnectedAccount).mockResolvedValue()
    })

    it('refuses a Google account granted less than the app asks for, and deletes it at Composio', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue(PARTIAL_SLIDES)

        expect(await refusalCode(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED))).toBe('connectionMissingPermissions')
        expect(getAuthConfigScopes).toHaveBeenCalledWith('rerun', SLIDES_AUTH_CONFIG)
        expect(deleteConnectedAccount).toHaveBeenCalledWith('rerun', 'ca_partial')
    })

    it('still refuses when Composio cannot delete the partial account', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue(PARTIAL_SLIDES)
        vi.mocked(deleteConnectedAccount).mockRejectedValue(new Error('Composio down'))

        expect(await refusalCode(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED))).toBe('connectionMissingPermissions')
    })

    it('accepts a Google account granted every permission the app asks for', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue({ ...PARTIAL_SLIDES, grantedScopes: [...SLIDES_REQUESTED, 'openid'] })

        await expect(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED)).resolves.toMatchObject({ id: PARTIAL_SLIDES.id })
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })

    it('does not compare the scopes of another provider, written in another form', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue(['Mail.Read', 'Mail.Send', 'offline_access'])
        vi.mocked(getConnectedAccount).mockResolvedValue({ ...PARTIAL_SLIDES, toolkit: 'outlook', grantedScopes: ['https://graph.microsoft.com/Mail.Read', 'https://graph.microsoft.com/Mail.Send'] })

        await expect(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED)).resolves.toMatchObject({ id: PARTIAL_SLIDES.id })
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })

    it('takes an account whose grant Composio does not report as complete, without reading the auth config', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue({ ...PARTIAL_SLIDES, grantedScopes: undefined })

        await expect(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED)).resolves.toMatchObject({ id: PARTIAL_SLIDES.id })
        expect(getAuthConfigScopes).not.toHaveBeenCalled()
    })

    it('takes the account as complete when the auth config cannot be read', async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue(PARTIAL_SLIDES)
        vi.mocked(getAuthConfigScopes).mockRejectedValue(new Error('Composio down'))

        await expect(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED)).resolves.toMatchObject({ id: PARTIAL_SLIDES.id })
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })

    // RER-1395: a mailbox connected with the Gmail box ticked and the contacts and profile ones left blank.
    it('keeps a Gmail account granted the mail without the contacts and profile permissions', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue(GMAIL_REQUESTED)
        vi.mocked(getConnectedAccount).mockResolvedValue({ ...PARTIAL_SLIDES, toolkit: 'gmail', grantedScopes: [GMAIL_FULL_ACCESS, 'openid', `${GOOGLE}userinfo.email`, `${GOOGLE}userinfo.profile`] })

        await expect(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED)).resolves.toMatchObject({ id: PARTIAL_SLIDES.id })
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })

    it('refuses a Gmail account granted the contacts but not the mail', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue(GMAIL_REQUESTED)
        vi.mocked(getConnectedAccount).mockResolvedValue({ ...PARTIAL_SLIDES, toolkit: 'gmail', grantedScopes: GMAIL_REQUESTED.filter(scope => scope !== GMAIL_FULL_ACCESS) })

        expect(await refusalCode(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED))).toBe('connectionMissingPermissions')
        expect(deleteConnectedAccount).toHaveBeenCalledWith('rerun', PARTIAL_SLIDES.id)
    })

    it("never judges, nor deletes, an account of another user", async () => {
        vi.mocked(getConnectedAccount).mockResolvedValue({ ...PARTIAL_SLIDES, userId: 'user-other' })

        expect(await refusalCode(assertConnectedAccount('rerun', PARTIAL_SLIDES.id, EXPECTED))).toBe('connectionMismatch')
        expect(getAuthConfigScopes).not.toHaveBeenCalled()
        expect(deleteConnectedAccount).not.toHaveBeenCalled()
    })
})

describe('missingRequestedScopes', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    // RER-575: once the Google Tasks auth config asks for the email too, an account connected before
    // must not look partial, or a refused tool call would send it back to sign in.
    it('never counts the email an older account was not asked for as missing', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue(['https://www.googleapis.com/auth/tasks', 'https://www.googleapis.com/auth/userinfo.email', 'openid'])

        expect(await missingRequestedScopes('rerun', { id: 'ca_old_tasks', toolkit: 'googletasks', grantedScopes: ['https://www.googleapis.com/auth/tasks'] }, 'ac_tasks')).toEqual([])
    })

    it('still counts a permission a tool needs', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue(['https://www.googleapis.com/auth/tasks', 'https://www.googleapis.com/auth/userinfo.email'])

        expect(await missingRequestedScopes('rerun', { id: 'ca_email_only', toolkit: 'googletasks', grantedScopes: ['https://www.googleapis.com/auth/userinfo.email'] }, 'ac_tasks')).toEqual(['https://www.googleapis.com/auth/tasks'])
    })

    it('still requires the contacts of an app other than Gmail', async () => {
        vi.mocked(getAuthConfigScopes).mockResolvedValue([`${GOOGLE}contacts.readonly`, `${GOOGLE}userinfo.email`])

        expect(await missingRequestedScopes('rerun', { id: 'ca_contacts', toolkit: 'googlecontacts', grantedScopes: [`${GOOGLE}userinfo.email`] }, 'ac_contacts')).toEqual([`${GOOGLE}contacts.readonly`])
    })

    it('cannot tell when Composio does not report the grant or the auth config cannot be read', async () => {
        expect(await missingRequestedScopes('rerun', { id: 'ca_unreported', toolkit: 'gmail' }, 'ac_gmail')).toBeUndefined()

        vi.mocked(getAuthConfigScopes).mockRejectedValue(new Error('Composio down'))
        expect(await missingRequestedScopes('rerun', { id: 'ca_gmail', toolkit: 'gmail', grantedScopes: [GMAIL_FULL_ACCESS] }, 'ac_gmail')).toBeUndefined()
    })
})

describe('connectedAccountName', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })

    it('names a Google account granted its email after that email', async () => {
        vi.mocked(googleAccountEmail).mockResolvedValue('mgandhi@example.com')

        expect(await connectedAccountName('rerun', { id: 'ca_tasks', toolkit: 'googletasks', grantedScopes: ['https://www.googleapis.com/auth/tasks', 'https://www.googleapis.com/auth/userinfo.email'] })).toBe('mgandhi@example.com')
        expect(googleAccountEmail).toHaveBeenCalledWith('rerun', 'ca_tasks')
        expect(proxyAccountGet).not.toHaveBeenCalled()
    })

    it('does not ask an account that was never granted its email', async () => {
        expect(await connectedAccountName('rerun', { id: 'ca_tasks', toolkit: 'googletasks', grantedScopes: ['https://www.googleapis.com/auth/tasks'] })).toBeUndefined()
        expect(await connectedAccountName('rerun', { id: 'ca_quickbooks', toolkit: 'quickbooks' })).toBeUndefined()
        expect(googleAccountEmail).not.toHaveBeenCalled()
        expect(proxyAccountGet).not.toHaveBeenCalled()
    })

    it('asks the app itself who the account is, at its own host', async () => {
        vi.mocked(proxyAccountGet).mockResolvedValue({ username: 'northwind.studio', id: '1784' })

        expect(await connectedAccountName('rerun', { id: 'ca_insta', toolkit: 'instagram', grantedScopes: ['instagram_business_basic'] })).toBe('@northwind.studio')
        expect(proxyAccountGet).toHaveBeenCalledWith('rerun', 'ca_insta', 'https://graph.instagram.com/me?fields=username')
    })

    it('names a YouTube account after its channel, not the Google email every channel shares', async () => {
        vi.mocked(proxyAccountGet).mockResolvedValue({ items: [{ id: 'UC1', snippet: { title: 'Northwind Gaming' } }] })
        vi.mocked(googleAccountEmail).mockResolvedValue('mgandhi@example.com')

        expect(await connectedAccountName('rerun', { id: 'ca_yt', toolkit: 'youtube', grantedScopes: ['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/userinfo.email'] })).toBe('Northwind Gaming')
        expect(googleAccountEmail).not.toHaveBeenCalled()
    })

    it('falls back on the Google email when the channel cannot be read', async () => {
        vi.mocked(proxyAccountGet).mockRejectedValue(new Error('youtube answered 403'))
        vi.mocked(googleAccountEmail).mockResolvedValue('mgandhi@example.com')

        expect(await connectedAccountName('rerun', { id: 'ca_yt', toolkit: 'youtube', grantedScopes: ['https://www.googleapis.com/auth/userinfo.email'] })).toBe('mgandhi@example.com')
    })

    it('never sends a token of another provider granted the bare email scope to Google', async () => {
        vi.mocked(proxyAccountGet).mockResolvedValue({ name: 'Mohandas Gandhi' })

        expect(await connectedAccountName('rerun', { id: 'ca_linkedin', toolkit: 'linkedin', grantedScopes: ['openid', 'profile', 'email', 'w_member_social'] })).toBe('Mohandas Gandhi')
        expect(proxyAccountGet).toHaveBeenCalledWith('rerun', 'ca_linkedin', 'https://api.linkedin.com/v2/userinfo')
        expect(googleAccountEmail).not.toHaveBeenCalled()
    })

    it('leaves the account unnamed when the app cannot be asked', async () => {
        vi.mocked(googleAccountEmail).mockRejectedValue(new Error('Composio down'))
        vi.mocked(proxyAccountGet).mockRejectedValue(new Error('Composio down'))

        expect(await connectedAccountName('rerun', { id: 'ca_gmail', toolkit: 'gmail', grantedScopes: ['https://www.googleapis.com/auth/userinfo.email'] })).toBeUndefined()
        expect(await connectedAccountName('rerun', { id: 'ca_insta', toolkit: 'instagram' })).toBeUndefined()
    })

    it('cuts a name longer than an account name may be', async () => {
        vi.mocked(proxyAccountGet).mockResolvedValue({ items: [{ snippet: { title: 'N'.repeat(80) } }] })

        expect(await connectedAccountName('rerun', { id: 'ca_yt', toolkit: 'youtube' })).toBe('N'.repeat(60))
    })
})
