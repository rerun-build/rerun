import { mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Database } from '@/app/api/database.types'
import { callRoute, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, keeps, tableResolver, type FakeSupabase, type SupabaseCall } from '@/test/supabase-fake'

type DeviceToken = Database['public']['Tables']['device_tokens']['Row']

const state = vi.hoisted(() => ({ db: null as FakeSupabase | null }))
const expo = vi.fn<typeof fetch>()
let rows: Partial<DeviceToken>[] = []
let fails: (call: SupabaseCall) => boolean = () => false

vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: async () => ({ userId: 'user-ada', workspace: { id: 7 } }),
}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', () => ({
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'user-ada', is_anonymous: false } } }) } }),
    getRequestAccessToken: async () => 'token',
}))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => (await import('@rerun/contracts')).RERUN_BRAND }))
vi.mock('@/lib/og/warm', () => ({ warmImage: vi.fn() }))

const { POST } = await import('./route')
const { pushNotification } = await import('@/app/api/_services/push.service')

const OLD_PHONE = 'ExponentPushToken[phone-before-transfer]'
const PHONE = 'ExponentPushToken[phone]'
const OLD_TABLET = 'ExponentPushToken[tablet-before-transfer]'
const TABLET = 'ExponentPushToken[tablet]'

const device = (token: string, appVersion: string | null, seen: string, rest: Partial<DeviceToken> = {}): Partial<DeviceToken> => ({ id: token, user_id: 'user-ada', token, platform: 'ios', app_version: appVersion, last_seen_at: seen, revoked_at: null, workspace_ids: null, ...rest })

const sync = (token: string, appVersion: string | undefined, platform: 'ios' | 'android' = 'ios') => callRoute(POST, mobileApi.syncDevicePush, { body: { token, platform, appVersion } })
const launch = async (...phone: Parameters<typeof sync>) => expectContract(mobileApi.syncDevicePush, await sync(...phone))

const ringing = () => rows.filter(row => row.revoked_at === null).map(row => row.token)

beforeEach(() => {
    rows = []
    fails = () => false
    state.db = fakeSupabase((table, calls) => {
        if (table !== 'device_tokens') return { data: null, count: 0 }
        if (calls.some(call => fails(call))) return { data: null, error: { message: 'connection reset' } }
        const upserted = calls.find(call => call.method === 'upsert')?.args[0] as Partial<DeviceToken> | undefined
        if (upserted) {
            const held = rows.find(row => row.token === upserted.token)
            if (held) Object.assign(held, upserted)
            else rows.push({ id: upserted.token, ...upserted })
            return { data: null }
        }
        const updated = calls.find(call => call.method === 'update')?.args[0] as Partial<DeviceToken> | undefined
        if (updated) {
            for (const row of rows.filter(row => calls.every(call => keeps(row, call)))) Object.assign(row, updated)
            return { data: null }
        }
        return tableResolver({ device_tokens: rows })(table, calls)
    })
    expo.mockReset().mockImplementation(async (_url, init) => Response.json({ data: (JSON.parse(String(init?.body)) as unknown[]).map(() => ({ status: 'ok' })) }))
    vi.stubGlobal('fetch', expo)
})

afterEach(() => vi.restoreAllMocks())

// RER-1898: the app moved to another Apple team at build 89. The update loses the keychain, so the same
// iPhone comes back with a new token while Expo still delivers to the one it had.
describe('an iPhone updated across the Apple team transfer', () => {
    it('gets one push per notification', async () => {
        rows = [device(OLD_PHONE, '1.0.6 (88)', '2026-12-22T16:52:12Z')]
        await launch(PHONE, '1.0.6 (92)')
        const recipient = { id: 'user-ada', prefs: null }
        await pushNotification(state.db!.client, {
            workspaceId: 7,
            agentId: null,
            agentName: 'Scout',
            conversationId: null,
            sourceKey: 'run-1',
            notification: { kind: 'question', message: 'Which client?', event: 'agent.run.waiting' },
            recipients: { 'user-ada': 'mine' },
            members: [recipient],
        } as unknown as Parameters<typeof pushNotification>[1])
        const messages = expo.mock.calls.flatMap(([, init]) => JSON.parse(String(init?.body)) as { to: string }[])
        expect(messages.map(message => message.to)).toEqual([PHONE])
    })

    it('silences the old build seen last, and the other one once that device updates too', async () => {
        rows = [device(OLD_TABLET, '1.0.5 (83)', '2026-12-10T08:00:00Z'), device(OLD_PHONE, '1.0.5 (83)', '2026-12-20T08:00:00Z')]
        await launch(PHONE, '1.0.6 (95)')
        expect(ringing()).toEqual([OLD_TABLET, PHONE])
        await launch(TABLET, '1.0.6 (95)')
        expect(ringing()).toEqual([PHONE, TABLET])
    })

    it('leaves every other device ringing', async () => {
        rows = [
            device(TABLET, '1.0.6 (89)', '2026-12-28T08:00:00Z'),
            device('ExponentPushToken[android]', '1.0.5 (83)', '2026-12-28T08:00:00Z', { platform: 'android' }),
            device('https://web.push.apple.com/browser', null, '2026-12-28T08:00:00Z', { platform: 'web' }),
            device('ExponentPushToken[unknown-build]', null, '2026-12-28T08:00:00Z'),
            device('ExponentPushToken[grace]', '1.0.5 (83)', '2026-12-28T08:00:00Z', { user_id: 'user-grace' }),
        ]
        const before = ringing()
        await launch(PHONE, '1.0.6 (95)')
        expect(ringing()).toEqual([...before, PHONE])
    })

    it.each([
        ['a build from before the transfer', '1.0.6 (88)', 'ios'],
        ['a build that does not say its number', undefined, 'ios'],
        ['an Android phone', '1.0.6 (95)', 'android'],
    ] as const)('silences nothing for %s', async (_caller, appVersion, platform) => {
        rows = [device(OLD_PHONE, '1.0.5 (83)', '2026-12-20T08:00:00Z')]
        await launch(PHONE, appVersion, platform)
        expect(ringing()).toEqual([OLD_PHONE, PHONE])
    })

    it('silences nothing when a token the account already has is refreshed', async () => {
        rows = [device(OLD_TABLET, '1.0.5 (83)', '2026-12-20T08:00:00Z'), device(PHONE, '1.0.6 (92)', '2026-12-22T08:00:00Z')]
        await launch(PHONE, '1.0.6 (95)')
        expect(ringing()).toEqual([OLD_TABLET, PHONE])
    })

    // The hub cannot tell a first install from an update: neither says which phone the old token was.
    it('silences the iPhone left on an old build when a second device installs the app, until it is opened', async () => {
        rows = [device(OLD_PHONE, '1.0.5 (83)', '2026-12-20T08:00:00Z')]
        await launch(TABLET, '1.0.6 (95)')
        expect(ringing()).toEqual([TABLET])
        await launch(OLD_PHONE, '1.0.5 (83)')
        expect(ringing()).toEqual([OLD_PHONE, TABLET])
    })

    it('registers nothing when the old token cannot be read, so the next launch silences it', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        rows = [device(OLD_PHONE, '1.0.6 (88)', '2026-12-22T16:52:12Z')]
        fails = call => call.method === 'select' && String(call.args[0]).includes('app_version')
        expect((await sync(PHONE, '1.0.6 (95)')).status).toBe(500)
        expect(ringing()).toEqual([OLD_PHONE])
        fails = () => false
        await launch(PHONE, '1.0.6 (95)')
        expect(ringing()).toEqual([PHONE])
    })

    it('still registers the iPhone when the old token cannot be silenced', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        rows = [device(OLD_PHONE, '1.0.6 (88)', '2026-12-22T16:52:12Z')]
        fails = call => call.method === 'update'
        expect(await launch(PHONE, '1.0.6 (95)')).toEqual({ on: true })
        expect(ringing()).toEqual([OLD_PHONE, PHONE])
        expect(logged).toHaveBeenCalledWith(expect.stringContaining('[push]'), expect.objectContaining({ message: 'connection reset' }))
    })
})
