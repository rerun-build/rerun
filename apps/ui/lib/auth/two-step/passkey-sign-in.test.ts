import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Database } from '@/app/api/database.types'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { TwoStepRecord } from './record'

const USER_ID = '3f2a6c1e-8b4d-4e7a-9c1f-2d5b8a7e6f10'

const state = vi.hoisted(() => ({
    record: {} as TwoStepRecord,
    appMetadata: { two_step: true } as Record<string, unknown>,
    triesLeft: true,
    claimTry: vi.fn<(userId: string) => Promise<boolean>>(async () => true),
    spent: new Set<string>(),
    signedChallenge: '',
    verified: true,
    verifyOptions: null as null | Record<string, unknown>,
    opened: true as boolean,
    elevate: vi.fn(async () => ({ accessToken: 'raised', refreshToken: 'raised-refresh' })),
    signOut: vi.fn(async () => ({ error: null })),
}))

vi.mock('@/lib/app-origin', () => ({ getAppOrigin: async () => 'https://app.rerun.build' }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => ({ name: 'Rerun' }) }))
vi.mock('./passkey-apps', () => ({ androidPasskeyApps: () => [] }))
vi.mock('./backup-sign-in', () => ({ claimSecondStepTry: state.claimTry }))
vi.mock('./recovery', () => ({ elevateSession: state.elevate }))
vi.mock('./store', () => ({
    readTwoStep: async () => structuredClone(state.record),
    writeTwoStep: async (_userId: string, record: TwoStepRecord | null) => {
        state.record = record ?? {}
    },
}))
vi.mock('@/lib/rate-limit/attempts', () => ({
    claimAttempt: async ([scope]: string[]) => {
        if (state.spent.has(scope)) return false
        state.spent.add(scope)
        return true
    },
}))
vi.mock('@/lib/auth/open-session', () => ({
    openSessionFor: async () => (state.opened ? { accessToken: 'aal1', refreshToken: 'aal1-refresh' } : null),
}))
vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({ auth: { admin: { getUserById: async () => ({ data: { user: { id: USER_ID, app_metadata: state.appMetadata } } }) } } }),
}))
vi.mock('@simplewebauthn/server', async importOriginal => ({
    ...(await importOriginal<typeof import('@simplewebauthn/server')>()),
    verifyAuthenticationResponse: async (options: { expectedChallenge: (challenge: string) => boolean; requireUserVerification: boolean }) => {
        state.verifyOptions = options
        if (!options.expectedChallenge(state.signedChallenge)) throw new Error('Unexpected authentication response challenge')
        return { verified: state.verified, authenticationInfo: { newCounter: 8 } }
    },
}))

const { passkeyAloneOptions, signInWithPasskeyAlone } = await import('./passkey-sign-in')

const session = { auth: { signOut: state.signOut } } as unknown as SupabaseClient<Database>
const passkey = { id: 'pk-1', credentialId: 'cred-1', publicKey: Buffer.from('key').toString('base64url'), counter: 7, name: 'Mac', createdAt: '2026-11-01T00:00:00Z', lastUsedAt: null }
const handleOf = (userId: string) => Buffer.from(userId, 'utf8').toString('base64url')
const answer = (overrides: { id?: string; userHandle?: string } = {}) =>
    ({ id: overrides.id ?? 'cred-1', response: { userHandle: 'userHandle' in overrides ? overrides.userHandle : handleOf(USER_ID) } }) as AuthenticationResponseJSON

async function freshChallenge() {
    state.signedChallenge = (await passkeyAloneOptions()).challenge
}

beforeEach(() => {
    vi.stubEnv('SUPABASE_SECRET_KEY', 'service-key')
    vi.stubEnv('TWO_STEP_SEAL_KEY', '')
    state.record = { recovery: { factorId: 'recovery', sealedSecret: 'sealed' }, passkeys: [passkey] }
    state.appMetadata = { two_step: true }
    state.triesLeft = true
    state.claimTry.mockReset().mockImplementation(async () => state.triesLeft)
    state.spent = new Set()
    state.verified = true
    state.opened = true
    state.verifyOptions = null
    state.elevate.mockClear()
    state.signOut.mockClear()
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
})

describe('passkeyAloneOptions', () => {
    it('names no account and asks the person to prove who they are on the device', async () => {
        const options = await passkeyAloneOptions()
        expect(options).toMatchObject({ rpId: 'app.rerun.build', userVerification: 'required' })
        expect(options.allowCredentials).toBeUndefined()
        expect(options.challenge).not.toBe((await passkeyAloneOptions()).challenge)
    })
})

describe('signInWithPasskeyAlone', () => {
    it('finds the account from the passkey, opens its session and raises it to aal2', async () => {
        await freshChallenge()
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: true, session: { accessToken: 'raised', refreshToken: 'raised-refresh' } })
        expect(state.verifyOptions).toMatchObject({ requireUserVerification: true })
        expect(state.record.passkeys?.[0]).toMatchObject({ counter: 8, lastUsedAt: expect.any(String) })
    })

    it('spends the challenge: the same answer sent again is refused', async () => {
        await freshChallenge()
        await signInWithPasskeyAlone(session, answer())
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: false, reason: 'refused' })
        expect(state.elevate).toHaveBeenCalledTimes(1)
    })

    it('refuses a challenge past its five minutes, or one the hub did not seal', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        await freshChallenge()
        vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1)
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: false, reason: 'refused' })

        state.signedChallenge = Buffer.from('made-up', 'utf8').toString('base64url')
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: false, reason: 'refused' })
        expect(state.elevate).not.toHaveBeenCalled()
    })

    it('refuses a passkey removed from the account, or a handle that names no account', async () => {
        await freshChallenge()
        expect(await signInWithPasskeyAlone(session, answer({ id: 'removed' }))).toEqual({ ok: false, reason: 'refused' })
        expect(await signInWithPasskeyAlone(session, answer({ userHandle: undefined }))).toEqual({ ok: false, reason: 'refused' })
        expect(await signInWithPasskeyAlone(session, answer({ userHandle: handleOf('not-an-id') }))).toEqual({ ok: false, reason: 'refused' })
        expect(state.elevate).not.toHaveBeenCalled()
    })

    it('refuses a signature that does not hold, and an account whose two-step is off', async () => {
        await freshChallenge()
        state.verified = false
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: false, reason: 'refused' })

        state.verified = true
        state.appMetadata = {}
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: false, reason: 'refused' })
        expect(state.elevate).not.toHaveBeenCalled()
    })

    it('says in the log why a passkey of the account was refused, and says nothing of an anonymous one', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        await signInWithPasskeyAlone(session, answer({ id: 'someone-elses' }))
        await signInWithPasskeyAlone(session, answer({ userHandle: handleOf('not-an-id') }))
        expect(warn).not.toHaveBeenCalled()

        state.signedChallenge = Buffer.from('made-up', 'utf8').toString('base64url')
        await signInWithPasskeyAlone(session, answer())
        expect(warn).toHaveBeenLastCalledWith('[two-step] passkey refused', { userId: USER_ID, reason: 'Unexpected authentication response challenge' })

        await freshChallenge()
        state.verified = false
        await signInWithPasskeyAlone(session, answer())
        expect(warn).toHaveBeenLastCalledWith('[two-step] passkey refused', { userId: USER_ID, reason: 'not verified' })

        state.verified = true
        await signInWithPasskeyAlone(session, answer())
        await signInWithPasskeyAlone(session, answer())
        expect(warn).toHaveBeenLastCalledWith('[two-step] passkey refused', { userId: USER_ID, reason: 'challenge already spent' })

        state.appMetadata = {}
        await signInWithPasskeyAlone(session, answer())
        expect(warn).toHaveBeenLastCalledWith('[two-step] passkey refused', { userId: USER_ID, reason: 'two-step off' })
        warn.mockRestore()
    })

    it('spends no try of the account on a passkey it does not hold, or a handle anyone could write', async () => {
        await freshChallenge()
        expect(await signInWithPasskeyAlone(session, answer({ id: 'someone-elses' }))).toEqual({ ok: false, reason: 'refused' })
        expect(await signInWithPasskeyAlone(session, answer({ userHandle: handleOf('not-an-id') }))).toEqual({ ok: false, reason: 'refused' })
        expect(state.claimTry).not.toHaveBeenCalled()
    })

    it('counts a passkey of the account with its second steps, and stops before checking it once they run out', async () => {
        await freshChallenge()
        state.triesLeft = false
        expect(await signInWithPasskeyAlone(session, answer())).toEqual({ ok: false, reason: 'too_many' })
        expect(state.claimTry).toHaveBeenCalledWith(USER_ID)
        expect(state.verifyOptions).toBeNull()
    })

    it('signs the half-open session out when it cannot be raised', async () => {
        await freshChallenge()
        state.elevate.mockRejectedValueOnce(new Error('Invalid TOTP code entered'))
        await expect(signInWithPasskeyAlone(session, answer())).rejects.toThrow('Invalid TOTP code entered')
        expect(state.signOut).toHaveBeenCalledWith({ scope: 'local' })
    })
})
