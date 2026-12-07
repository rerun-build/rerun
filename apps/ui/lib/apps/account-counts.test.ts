import { describe, expect, it } from 'vitest'
import { fakeSupabase } from '@/test/supabase-fake'
import { readAppAccountCounts } from './account-counts'

describe('readAppAccountCounts', () => {
    it('counts the accounts holding a slot per app, the one still signing in aside', async () => {
        const fake = fakeSupabase(() => ({
            data: [
                { app_slug: 'linkedin', status: 'connected' },
                { app_slug: 'linkedin', status: 'needs_reconnect' },
                { app_slug: 'linkedin', status: 'connecting' },
                { app_slug: 'whatsapp', status: 'paused' },
            ],
        }))

        await expect(readAppAccountCounts(fake.client, 7, ['linkedin', 'whatsapp', 'slack'])).resolves.toEqual({ linkedin: 2, whatsapp: 1 })
        expect(fake.chainsOn('app_connections')).toHaveLength(1)
    })

    it('reads nothing for a workspace that sees no paid app', async () => {
        const fake = fakeSupabase()
        await expect(readAppAccountCounts(fake.client, 7, [])).resolves.toEqual({})
        expect(fake.calls).toHaveLength(0)
    })

    it('throws when the read fails, rather than counting no account', async () => {
        const fake = fakeSupabase(() => ({ error: { message: 'down' } }))
        await expect(readAppAccountCounts(fake.client, 7, ['slack'])).rejects.toThrow('down')
    })
})
