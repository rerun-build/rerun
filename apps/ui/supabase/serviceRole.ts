import type { Database } from '@/app/api/database.types'
import { createClient } from '@supabase/supabase-js'

// Outside the browser, autoRefreshToken starts a setInterval that never stops and keeps alive the
// context of the request that created the client: one client per request made prod leak.
export function createServiceRoleClient() {
    return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
}
