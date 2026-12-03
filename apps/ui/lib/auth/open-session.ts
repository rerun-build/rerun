import 'server-only'

import type { Database } from '@/app/api/database.types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import type { SupabaseClient } from '@supabase/supabase-js'

export type OpenedSession = { accessToken: string; refreshToken: string }

// A session for the account, opened by the hub once it has vouched for the person itself: a magic link
// minted for the account's address and spent by `session`, nothing mailed. The request's own client
// sets its cookies; a client without them only holds the session, whose tokens are handed back.
export async function openSessionFor(session: SupabaseClient<Database>, userId: string, logPrefix: string): Promise<OpenedSession | null> {
    const admin = createServiceRoleClient()
    const { data: account } = await admin.auth.admin.getUserById(userId)
    const email = account.user?.email
    if (!email) return null
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
    const tokenHash = link.properties?.hashed_token
    if (linkError || !tokenHash) {
        console.error(`[${logPrefix}] token failed`, linkError?.message)
        return null
    }
    const { data, error } = await session.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
    if (error || !data.session) {
        console.error(`[${logPrefix}] session failed`, error?.message)
        return null
    }
    return { accessToken: data.session.access_token, refreshToken: data.session.refresh_token }
}
