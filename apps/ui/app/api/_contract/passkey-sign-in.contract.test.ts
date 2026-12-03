import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { callRoute, expectContract } from '@/test/mobile-contract'

// The app's sign-in by a passkey alone. The WebAuthn checks and the session the hub opens are
// replaced: what is checked is what the app reads back.
const state = vi.hoisted(() => ({
    passkeyAloneOptions: vi.fn(),
    signInWithPasskeyAlone: vi.fn(),
    whiteLabel: false,
}))

vi.mock('@/supabase/server', () => ({ createSessionlessClient: () => ({}) }))
vi.mock('@/lib/auth/two-step/passkey-sign-in', () => ({ passkeyAloneOptions: state.passkeyAloneOptions, signInWithPasskeyAlone: state.signInWithPasskeyAlone }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => (state.whiteLabel ? { kind: 'organization', name: 'Acme' } : { kind: 'rerun', name: 'Rerun' }) }))
vi.mock('@rerun/contracts', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/contracts')>()), isWhiteLabel: () => state.whiteLabel }))

const OPTIONS = { challenge: 'c4allenge', rpId: 'app.rerun.build', timeout: 60000, userVerification: 'required' as const }
const ASSERTION = { id: 'cred-1', rawId: 'cred-1', type: 'public-key' as const, response: { clientDataJSON: 'cdj', authenticatorData: 'ad', signature: 'sig', userHandle: 'dXNlci1hZGE' }, authenticatorAttachment: null }
const BODY = { assertion: ASSERTION }

beforeEach(() => {
    state.passkeyAloneOptions.mockReset().mockResolvedValue({ ...OPTIONS, allowCredentials: undefined, extensions: undefined })
    state.signInWithPasskeyAlone.mockReset()
    state.whiteLabel = false
})

describe('POST /api/v1/auth/passkey/options', () => {
    it('hands the options of a sign-in that names no account', async () => {
        const { POST } = await import('@/app/api/v1/auth/passkey/options/route')
        expect(await expectContract(mobileApi.passkeyAloneOptions, await callRoute(POST, mobileApi.passkeyAloneOptions, {}))).toEqual({ options: OPTIONS })
    })

    it('offers none on an organization address', async () => {
        state.whiteLabel = true
        const { POST } = await import('@/app/api/v1/auth/passkey/options/route')
        expect(await expectContract(mobileApi.passkeyAloneOptions, await callRoute(POST, mobileApi.passkeyAloneOptions, {}))).toEqual({ options: null })
        expect(state.passkeyAloneOptions).not.toHaveBeenCalled()
    })
})

describe('POST /api/v1/auth/passkey/session', () => {
    it('hands over the session the passkey opened at aal2', async () => {
        state.signInWithPasskeyAlone.mockResolvedValue({ ok: true, session: { accessToken: 'aal2-token', refreshToken: 'r3fr35h' } })
        const { POST } = await import('@/app/api/v1/auth/passkey/session/route')
        const res = await callRoute(POST, mobileApi.signInWithPasskeyAlone, { body: BODY })
        expect(await expectContract(mobileApi.signInWithPasskeyAlone, res)).toEqual({ session: { accessToken: 'aal2-token', refreshToken: 'r3fr35h' } })
        expect(state.signInWithPasskeyAlone).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'cred-1', clientExtensionResults: {}, authenticatorAttachment: undefined }))
    })

    it('refuses an unknown or removed passkey with 400, and too many tries with 429', async () => {
        const { POST } = await import('@/app/api/v1/auth/passkey/session/route')
        state.signInWithPasskeyAlone.mockResolvedValue({ ok: false, reason: 'refused' })
        expect(await expectContract(mobileApi.signInWithPasskeyAlone, await callRoute(POST, mobileApi.signInWithPasskeyAlone, { body: BODY }), 400)).toMatchObject({ code: 'passkeySignInRefused' })
        state.signInWithPasskeyAlone.mockResolvedValue({ ok: false, reason: 'too_many' })
        expect(await expectContract(mobileApi.signInWithPasskeyAlone, await callRoute(POST, mobileApi.signInWithPasskeyAlone, { body: BODY }), 429)).toMatchObject({ code: 'backupCodeTooManyTries' })
    })

    it('answers 400 when the session cannot be opened, and refuses on an organization address', async () => {
        const { POST } = await import('@/app/api/v1/auth/passkey/session/route')
        state.signInWithPasskeyAlone.mockRejectedValue(new Error('Could not open the session'))
        expect(await expectContract(mobileApi.signInWithPasskeyAlone, await callRoute(POST, mobileApi.signInWithPasskeyAlone, { body: BODY }), 400)).toMatchObject({ code: 'passkeyRefused' })
        state.whiteLabel = true
        expect(await expectContract(mobileApi.signInWithPasskeyAlone, await callRoute(POST, mobileApi.signInWithPasskeyAlone, { body: BODY }), 400)).toMatchObject({ code: 'passkeySignInRefused' })
    })
})
