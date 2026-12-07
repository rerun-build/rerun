import { describe, expect, it, vi } from 'vitest'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase } from '@/test/supabase-fake'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

describe('the service-role client of a test', () => {
    it('is undefined until a test hands one', () => {
        expect(createServiceRoleClient()).toBeUndefined()
    })

    it('is the client of the fake the test hands, which it gets back', async () => {
        const fake = fakeSupabase(table => (table === 'agents' ? { data: [{ id: 'agent-1' }] } : undefined))
        expect(withServiceRole(fake)).toBe(fake)
        expect(createServiceRoleClient()).toBe(fake.client)
        await expect(createServiceRoleClient().from('agents').select('id')).resolves.toMatchObject({ data: [{ id: 'agent-1' }] })
    })

    it('follows the last fake handed', () => {
        const first = withServiceRole(fakeSupabase())
        const second = withServiceRole(fakeSupabase())
        expect(createServiceRoleClient()).toBe(second.client)
        expect(createServiceRoleClient()).not.toBe(first.client)
    })
})
