import type { Database } from '@/app/api/database.types'
import { onDemoPage } from '@/lib/demo/paths'
import { DemoRealtimeSocket } from '@/lib/demo/realtime-socket'
import { createBrowserClient } from '@supabase/ssr'

// A public demo has no session: no cookie is read or written, and every request goes to the page's
// `fetch`, which the demo answers from its fixtures (`lib/demo/backend.ts`).
function createDemoClient() {
    return createBrowserClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
        cookies: { getAll: () => [], setAll: () => {} },
        global: { fetch: (...args) => window.fetch(...args) },
        realtime: { transport: DemoRealtimeSocket as unknown as typeof WebSocket },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
}

export function createClient() {
    if (onDemoPage()) return createDemoClient()
    return createBrowserClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!)
}
