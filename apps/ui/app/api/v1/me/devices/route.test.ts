import { fakeSupabase, type FakeSupabase } from '@/test/supabase-fake'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let supabase: FakeSupabase = fakeSupabase()
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => supabase.client }))

let user: { id: string; is_anonymous: boolean } | null = { id: 'user-1', is_anonymous: false }
vi.mock('@/supabase/server', () => ({
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
    getRequestAccessToken: async () => 'jwt',
}))

const { POST, DELETE } = await import('./route')

const segment = { params: Promise.resolve({}) }
const url = 'https://app.rerun.build/api/v1/me/devices'
const call = (handler: typeof POST, body: object) => handler(new Request(url, { method: 'POST', body: JSON.stringify(body) }), segment)
const TOKEN = 'ExponentPushToken[a-b_c]'

describe('/api/v1/me/devices', () => {
    beforeEach(() => {
        user = { id: 'user-1', is_anonymous: false }
        supabase = fakeSupabase()
    })

    it('registers the token of the caller, and wakes a revoked one of theirs', async () => {
        expect((await call(POST, { token: TOKEN, platform: 'ios', appVersion: '1.0.0 (7)' })).status).toBe(204)
        const [write] = supabase.writes('device_tokens')
        expect(write.method).toBe('upsert')
        expect(write.payload).toMatchObject({ user_id: 'user-1', token: TOKEN, platform: 'ios', app_version: '1.0.0 (7)', revoked_at: null })
    })

    it('registers an Android phone the same way', async () => {
        expect((await call(POST, { token: TOKEN, platform: 'android', appVersion: '1.0.0 (3)' })).status).toBe(204)
        expect(supabase.writes('device_tokens')[0].payload).toMatchObject({ token: TOKEN, platform: 'android', app_version: '1.0.0 (3)' })
        expect((await call(POST, { token: TOKEN, platform: 'windows' })).status).toBe(400)
    })

    it('revokes only the caller’s own token on sign-out', async () => {
        expect((await call(DELETE, { token: TOKEN, platform: 'ios' })).status).toBe(204)
        const [write] = supabase.writes('device_tokens')
        expect(write.method).toBe('update')
        expect(write.filters.map(filter => filter.args)).toEqual([
            ['token', TOKEN],
            ['user_id', 'user-1'],
        ])
    })

    it('refuses an empty token, one that is not an Expo token, and a signed-out caller', async () => {
        expect((await call(POST, { token: ' ', platform: 'ios' })).status).toBe(400)
        expect((await call(POST, { token: 'anything-at-all', platform: 'ios' })).status).toBe(400)
        user = null
        expect((await call(POST, { token: TOKEN, platform: 'ios' })).status).toBe(401)
        expect(supabase.writes('device_tokens')).toHaveLength(0)
    })
})
