import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, type FakeSupabase } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({ getServerSession: vi.fn() }))

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: mocks.getServerSession }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))

const { createServiceRoleClient } = await import('@/supabase/serviceRole')
const { removeWebPushSubscriptionAction, saveWebPushSubscriptionAction, webPushPublicKeyAction } = await import('./web-push.actions')

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc:APA91b'
const SUBSCRIPTION = { endpoint: ENDPOINT, p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' }

let db: FakeSupabase

beforeEach(() => {
    vi.clearAllMocks()
    db = fakeSupabase(() => undefined)
    vi.mocked(createServiceRoleClient).mockReturnValue(db.client)
    mocks.getServerSession.mockResolvedValue({ user: { id: 'user-1' } })
})

afterEach(() => vi.unstubAllEnvs())

describe('webPushPublicKeyAction', () => {
    it('hands the public key, and nothing on a hub without its VAPID pair', async () => {
        vi.stubEnv('WEB_PUSH_VAPID_PUBLIC_KEY', 'public-key')
        vi.stubEnv('WEB_PUSH_VAPID_PRIVATE_KEY', 'private-key')
        await expect(webPushPublicKeyAction()).resolves.toBe('public-key')
        vi.stubEnv('WEB_PUSH_VAPID_PRIVATE_KEY', '')
        await expect(webPushPublicKeyAction()).resolves.toBeNull()
    })
})

describe('saveWebPushSubscriptionAction', () => {
    it('saves the browser as a web device of the signed-in person, live again', async () => {
        await expect(saveWebPushSubscriptionAction(SUBSCRIPTION)).resolves.toEqual({ ok: true })
        const [write] = db.writes('device_tokens')
        expect(write.method).toBe('upsert')
        expect(write.payload).toMatchObject({ user_id: 'user-1', token: ENDPOINT, platform: 'web', web_push_p256dh: SUBSCRIPTION.p256dh, web_push_auth: SUBSCRIPTION.auth, revoked_at: null })
    })

    it('refuses someone signed out, and an endpoint that is not a push service over https', async () => {
        mocks.getServerSession.mockResolvedValueOnce({ user: null })
        await expect(saveWebPushSubscriptionAction(SUBSCRIPTION)).resolves.toMatchObject({ ok: false, code: 'notAuthenticated' })
        await expect(saveWebPushSubscriptionAction({ ...SUBSCRIPTION, endpoint: 'http://push.example.com/x' })).resolves.toMatchObject({ ok: false })
        await expect(saveWebPushSubscriptionAction({ ...SUBSCRIPTION, endpoint: 'https://internal.rerun.example/hook' })).resolves.toMatchObject({ ok: false })
        await expect(saveWebPushSubscriptionAction({ ...SUBSCRIPTION, endpoint: 'https://fcm.googleapis.com.evil.example/x' })).resolves.toMatchObject({ ok: false })
        expect(db.writes('device_tokens')).toEqual([])
    })
})

describe('removeWebPushSubscriptionAction', () => {
    it('revokes the browser for the signed-in person only', async () => {
        await expect(removeWebPushSubscriptionAction(ENDPOINT)).resolves.toEqual({ ok: true })
        const [write] = db.writes('device_tokens')
        expect(write.method).toBe('update')
        expect(write.payload).toMatchObject({ revoked_at: expect.any(String) })
        expect(write.filters.map(call => call.args)).toEqual([
            ['token', ENDPOINT],
            ['user_id', 'user-1'],
        ])
    })
})
