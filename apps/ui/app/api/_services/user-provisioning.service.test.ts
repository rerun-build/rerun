import type { User } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, type FakeSupabase } from '@/test/supabase-fake'

const payloads = (client: FakeSupabase) => client.writes('user_phones').map(write => write.payload)

const grantRerunTopup = vi.fn()
vi.mock('@rerun/cloud/billing.server', () => ({ grantRerunTopup: (...args: unknown[]) => grantRerunTopup(...args) }))
vi.mock('@rerun/cloud/illustrations', () => ({ ILLUSTRATION_ENTRIES: [] }))

let service = fakeSupabase()
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => service.client }))

const { provisionUser } = await import('./user-provisioning.service')

const account = { id: 'user-1' } as User

// The request client only reads the users row; the service role answers the stamp with the row it wrote.
const existing = (signedUpAt: string | null) => fakeSupabase(table => (table === 'users' ? { data: { id: 'user-1', workspace_id: 7, signed_up_at: signedUpAt } } : undefined))
const stampLands = () => {
    service = fakeSupabase(table => (table === 'users' ? { data: [{ id: 'user-1' }] } : undefined))
}

beforeEach(() => {
    grantRerunTopup.mockReset()
    stampLands()
})

describe('provisionUser', () => {
    it('stamps a row left without its signup, with the allowance, once', async () => {
        expect(await provisionUser(existing(null).client, account)).toEqual({ signedUp: true, created: false })

        expect(grantRerunTopup).toHaveBeenCalledTimes(1)
    })

    it('asks no account for a phone number as it signs up', async () => {
        service = fakeSupabase(table => (table === 'workspaces' ? { data: { id: 7 } } : undefined))

        expect(await provisionUser(fakeSupabase().client, account)).toEqual({ signedUp: true, created: true })
        expect(await provisionUser(existing(null).client, account)).toEqual({ signedUp: true, created: false })

        expect(payloads(service)).toEqual([])
    })

    it('stamps and credits a new account as it is born', async () => {
        service = fakeSupabase(table => (table === 'workspaces' ? { data: { id: 7 } } : undefined))
        const request = fakeSupabase()

        expect(await provisionUser(request.client, account)).toEqual({ signedUp: true, created: true })

        expect(service.writes('users').map(write => write.payload)).toEqual([expect.objectContaining({ signed_up_at: expect.any(String) })])
        expect(grantRerunTopup).toHaveBeenCalledWith(7, expect.any(Number))
    })

    it('keeps on the workspace how its owner reached Rerun, and nothing when that is unknown', async () => {
        service = fakeSupabase(table => (table === 'workspaces' ? { data: { id: 7 } } : undefined))
        const attribution = { first: { utm_source: 'meta', utm_content: 'ad_b', fbclid: 'abc123' }, last: { utm_source: 'meta', utm_content: 'ad_b', fbclid: 'abc123' } }

        await provisionUser(fakeSupabase().client, account, { attribution })
        await provisionUser(fakeSupabase().client, account)

        expect(service.writes('workspaces').map(write => (write.payload as Record<string, unknown>).attribution)).toEqual([attribution, null])
    })

    it('writes the users row with the service role, never through the request client', async () => {
        service = fakeSupabase(table => (table === 'workspaces' ? { data: { id: 7 } } : undefined))
        const request = fakeSupabase()

        await provisionUser(request.client, account)

        expect(request.writes('users')).toEqual([])
        expect(service.writes('users').map(write => write.payload)).toEqual([expect.objectContaining({ id: 'user-1', workspace_id: 7 })])
        expect(service.writes('workspace_members').map(write => write.payload)).toEqual([{ user_id: 'user-1', workspace_id: 7, role: 'admin' }])
    })
})

describe('provisionUser on an install without the illustration library', () => {
    it('creates the workspace with no icon rather than a link to a missing file', async () => {
        service = fakeSupabase(table => (table === 'workspaces' ? { data: { id: 7 } } : undefined))

        await provisionUser(fakeSupabase().client, account)

        const inserts = service.writes('workspaces').filter(write => write.method === 'insert').map(write => write.payload)
        expect(inserts).toEqual([expect.objectContaining({ icon_url: null })])
    })
})
