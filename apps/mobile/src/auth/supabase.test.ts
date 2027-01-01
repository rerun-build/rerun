import { forgetStoredSession, readStoredSession, supabase } from '@/auth/supabase'

type AuthListener = (event: string, session: { access_token: string } | null) => void

jest.mock('@supabase/supabase-js', () => {
    const authListeners: AuthListener[] = []
    const created: unknown[][] = []
    return {
        authListeners,
        created,
        createClient: (...args: unknown[]) => (created.push(args), {
            auth: {
                onAuthStateChange: (listener: AuthListener) => {
                    authListeners.push(listener)
                    return { data: { subscription: { unsubscribe: () => {} } } }
                },
                startAutoRefresh: () => {},
                stopAutoRefresh: () => {},
            },
            realtime: { setAuth: jest.fn(async (_token?: string) => {}) },
        }),
    }
})
const mockPhone = new Map<string, string>()
jest.mock('@/auth/secure-storage', () => ({ secureStorage: { getItem: async (key: string) => mockPhone.get(key) ?? null, removeItem: async (key: string) => void mockPhone.delete(key) } }))
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))
jest.mock('@/config/environment', () => ({ environment: { supabaseUrl: 'http://127.0.0.1:54321', supabasePublishableKey: 'key' } }))

const { authListeners, created } = jest.requireMock<{ authListeners: AuthListener[]; created: [string, string, { auth: { storageKey: string } }][] }>('@supabase/supabase-js')
const setAuth = jest.mocked(supabase.realtime.setAuth)
const emit = (event: string, session: { access_token: string } | null) => authListeners.forEach(listener => listener(event, session))

describe('the app supabase client', () => {
    beforeEach(() => setAuth.mockClear())

    // RER-1599: the second step raises the session to aal2 without the SIGNED_IN or TOKEN_REFRESHED that
    // supabase-js waits for, and the channels kept the aal1 token the two-step policies answer nothing.
    it('hands Realtime the session an authenticator code raised', () => {
        emit('MFA_CHALLENGE_VERIFIED', { access_token: 'jwt-aal2' })
        expect(setAuth).toHaveBeenCalledWith('jwt-aal2')
    })

    it('leaves the sign-in and the refresh to supabase-js, which hands them over itself', () => {
        emit('SIGNED_IN', { access_token: 'jwt-aal1' })
        emit('TOKEN_REFRESHED', { access_token: 'jwt-refreshed' })
        expect(setAuth).not.toHaveBeenCalled()
    })

    it('does nothing for a verification that left no session', () => {
        emit('MFA_CHALLENGE_VERIFIED', null)
        expect(setAuth).not.toHaveBeenCalled()
    })

    // Another name would sign every phone out at the update.
    it('keeps the session under the name supabase-js gives it by default', async () => {
        const [url, key, options] = created[0]
        const { createClient } = jest.requireActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js')
        for (const address of [url, 'https://abcdefgh.supabase.co']) {
            const byDefault = createClient(address, key, { auth: { autoRefreshToken: false, persistSession: false } }) as unknown as { storageKey: string }
            expect(byDefault.storageKey).toBe(address === url ? options.auth.storageKey : 'sb-abcdefgh-auth-token')
        }
    })

    it('reads the session the phone keeps, and forgets it', async () => {
        const { storageKey } = created[0][2].auth
        expect(await readStoredSession()).toBeNull()
        mockPhone.set(storageKey, JSON.stringify({ access_token: 'expired' }))
        expect(await readStoredSession()).toEqual({ access_token: 'expired' })
        await forgetStoredSession()
        expect(await readStoredSession()).toBeNull()
    })
})
