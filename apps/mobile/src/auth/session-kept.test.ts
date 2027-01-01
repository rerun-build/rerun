import { createClient, type Session } from '@supabase/supabase-js'

// What the phone keeps when the app is closed, and the writes it was in the middle of.
const mockStore = new Map<string, string>()
const mockKeychain: { beforeChange: (change: 'write' | 'delete') => Promise<void> | void } = { beforeChange: () => {} }
jest.mock('expo-secure-store', () => ({
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (key: string) => mockStore.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => {
        await mockKeychain.beforeChange('write')
        mockStore.set(key, value)
    },
    deleteItemAsync: async (key: string) => {
        await mockKeychain.beforeChange('delete')
        mockStore.delete(key)
    },
}))
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))

const KEY = 'sb-test-auth-token'
const HOUR = 3600
const LONG_ENOUGH_FOR_THREE_CHUNKS = 'x'.repeat(4000)
const MOST_KEYCHAIN_CHANGES_OF_A_WRITE = 12

const sessionOf = (name: string, expiresIn: number) => ({
    access_token: `access-${name}`,
    refresh_token: `refresh-${name}`,
    token_type: 'bearer',
    expires_in: HOUR,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    user: { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: { pad: LONG_ENOUGH_FOR_THREE_CHUNKS }, created_at: '' },
})
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const refreshed = () => json(200, sessionOf('new', HOUR))
const settle = () => new Promise(resolve => setTimeout(resolve, 50))

// The modules are loaded again, as by an app opened again: nothing of the closed one is left but the Keychain.
function openApp(answers: (() => Response)[] = []) {
    const loaded = {} as { secureStorage: typeof import('@/auth/secure-storage').secureStorage; refreshFetch: typeof import('@/auth/refresh-fetch').refreshFetch }
    jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        Object.assign(loaded, require('@/auth/secure-storage'), require('@/auth/refresh-fetch'))
    })
    const queue = [...answers]
    const send = async () => (queue.shift() ?? refreshed)()
    const connect = () => {
        const events: string[] = []
        const client = createClient('http://supabase.test', 'key', {
            auth: { storage: loaded.secureStorage, storageKey: KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false },
            global: { fetch: loaded.refreshFetch(send as unknown as typeof fetch) },
        })
        client.auth.onAuthStateChange(event => void events.push(event))
        return { client, events }
    }
    const stored = async () => {
        const raw = await loaded.secureStorage.getItem(KEY)
        return raw ? (JSON.parse(raw) as Session).refresh_token : null
    }
    return { connect, stored, storage: loaded.secureStorage }
}

describe('a session nobody closed', () => {
    beforeEach(async () => {
        mockStore.clear()
        mockKeychain.beforeChange = () => {}
        jest.spyOn(console, 'error').mockImplementation(() => {})
        await openApp().storage.setItem(KEY, JSON.stringify(sessionOf('old', -60)))
    })

    // RER-2106: iOS closes an app in the background at any moment, the write of a refreshed session included.
    it.each(Array.from({ length: MOST_KEYCHAIN_CHANGES_OF_A_WRITE }, (_, done) => done))('is still on the phone when the app is closed after %i changes of the Keychain', async done => {
        let changes = 0
        mockKeychain.beforeChange = () => (changes++ < done ? undefined : new Promise<void>(() => {}))
        openApp().storage.setItem(KEY, JSON.stringify(sessionOf('new', HOUR)))
        await settle()

        mockKeychain.beforeChange = () => {}
        expect(['refresh-old', 'refresh-new']).toContain(await openApp().stored())
    })

    it('is still on the phone when the Keychain refuses to keep the refreshed one', async () => {
        mockKeychain.beforeChange = change => {
            if (change === 'write') throw new Error('errSecInteractionNotAllowed')
        }
        await expect(openApp().storage.setItem(KEY, JSON.stringify(sessionOf('new', HOUR)))).rejects.toThrow('errSecInteractionNotAllowed')

        mockKeychain.beforeChange = () => {}
        expect(await openApp().stored()).toBe('refresh-old')
    })

    it.each<[string, () => Response]>([
        ['a 500', () => json(500, { code: 500, error_code: 'unexpected_failure', msg: 'unexpected EOF' })],
        ['a 429', () => json(429, { code: 429, error_code: 'over_request_rate_limit', msg: 'rate' })],
        ['a 403 page of a firewall', () => new Response('<html>blocked</html>', { status: 403 })],
        ['the page of a captive portal', () => new Response('<html>sign in to the wifi</html>', { status: 200 })],
        ['an empty answer', () => json(200, {})],
        ['a 504', () => json(504, {})],
        [
            'no network',
            () => {
                throw new TypeError('Network request failed')
            },
        ],
    ])('goes on after %s to its refresh', async (_name, failure) => {
        const app = openApp([failure])
        const { client, events } = app.connect()
        const { data } = await client.auth.getSession()
        await settle()

        expect(data.session?.refresh_token).toBe('refresh-new')
        expect(await app.stored()).toBe('refresh-new')
        expect(events).not.toContain('SIGNED_OUT')
    })

    it('ends when Supabase says it is over', async () => {
        const app = openApp([() => json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' })])
        const { client } = app.connect()
        expect((await client.auth.getSession()).data.session).toBeNull()
        expect(await app.stored()).toBeNull()
    })
})
