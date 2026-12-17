import { reportBestEffortFailure } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'

// The email an account signs in with, as Supabase Auth holds it: the identity PostHog knows the person by
// (`identifyPerson` on the web reads the same one), so a placeholder of an account born from a phone
// number is kept. A reader that writes to the person passes it through `realEmail`. Null when the
// account has none or is gone; any other failure of Auth is reported, not thrown.
export async function accountEmail(supabase: SupabaseClient<Database>, userId: string): Promise<string | null> {
    const { data, error } = await supabase.auth.admin.getUserById(userId)
    if (error && error.status !== 404) reportBestEffortFailure(error, 'account email not read', { userId })
    return data.user?.email ?? null
}
