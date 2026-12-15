'use server'

import { nudgeSnooze, nudgeSnoozedUntil, type MobileAppNudgeState } from '@/lib/mobile-app'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getAuthUser } from '@/supabase/session/getServerSession'
import { selectCount } from '@/supabase/supabase-helpers'

// Whether the person already opened the mobile app, and until when they put its offer away. Read
// here: `app_build_days` has no policy for a signed-in browser, and the auth server holds the
// snooze fresher than the session's token.
export async function readMobileAppNudgeAction(): Promise<MobileAppNudgeState | null> {
    const account = await getAuthUser()
    if (!account || account.is_anonymous) return null
    const { data: days, error } = await selectCount(createServiceRoleClient(), 'app_build_days', { user_id: account.id })
    if (error) throw new Error(error.message)
    return { usedApp: (days ?? 0) > 0, snoozedUntil: nudgeSnoozedUntil(account.app_metadata) }
}

// Kept on the account, which only the service role writes: the offer stays away on every computer.
export async function snoozeMobileAppNudgeAction(): Promise<void> {
    const account = await getAuthUser()
    if (!account || account.is_anonymous) return
    const { error } = await createServiceRoleClient().auth.admin.updateUserById(account.id, { app_metadata: nudgeSnooze(new Date()) })
    if (error) throw new Error(error.message)
}
