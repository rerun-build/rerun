import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'

import type { Database } from '@/app/api/database.types'

// The service-role client of a server module, for its tests. A test file swaps the module for this
// one, then hands each test the fake it reads from (`fakeSupabase`, a memory database, a world):
//
//   vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
//   const db = withServiceRole(fakeSupabase(resolve))
//
// Each test file gets its own instance, and the client is undefined until a test hands one.
export const createServiceRoleClient = vi.fn<() => SupabaseClient<Database>>()

export function withServiceRole<Fake extends { client: unknown }>(fake: Fake): Fake {
    createServiceRoleClient.mockReturnValue(fake.client as SupabaseClient<Database>)
    return fake
}
