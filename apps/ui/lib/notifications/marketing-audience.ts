// Who a marketing message (an email or a WhatsApp nobody asked for) may go to, whatever it says.
// Billing messages are not concerned: they report a fact with consequences and always go.
// No 'server-only': the lifecycle emails and the WhatsApp sequence run in Trigger.dev tasks.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { TEAM_EMAIL_DOMAINS } from '@rerun/cloud/senders'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { DAY_MS } from '@rerun/contracts'

// Nobody who has not opened the app, on the web or on a phone, for this long hears from Rerun's
// marketing: writing to them is what spends a domain's reputation.
export const MARKETING_INACTIVE_AFTER_MS = 30 * DAY_MS

export type MarketingRefusal = 'team_account' | 'inactive'

// The team and its test accounts never receive the marketing their own product sends.
export function isTeamAddress(email: string): boolean {
    const domain = email.trim().toLowerCase().split('@').pop() ?? ''
    return TEAM_EMAIL_DOMAINS.some(team => domain === team || domain.endsWith(`.${team}`))
}

// The latest sign of life: the web app's presence beat (gone as soon as the tab is hidden), a day the
// web app was open on a workspace, a day the mobile app called the hub, or the signup itself for
// someone who has not been seen since.
export function lastActiveAt(signals: { lastSeenAt: Date | null; lastWebDay: Date | null; lastAppDay: Date | null; signedUpAt: Date | null }): Date | null {
    const times = [signals.lastSeenAt, signals.lastWebDay, signals.lastAppDay, signals.signedUpAt].filter((value): value is Date => !!value).map(value => value.getTime())
    return times.length ? new Date(Math.max(...times)) : null
}

export function isInactive(activeAt: Date | null, now: Date): boolean {
    return !activeAt || now.getTime() - activeAt.getTime() > MARKETING_INACTIVE_AFTER_MS
}

// The same two rules for one person, read from the database: what the WhatsApp sequence asks
// before a marketing message. The email sweep reads them in bulk (lifecycle/discovery.ts).
export async function marketingRefusal(supabase: SupabaseClient<Database>, userId: string, now: Date): Promise<MarketingRefusal | null> {
    const since = new Date(now.getTime() - MARKETING_INACTIVE_AFTER_MS).toISOString().slice(0, 10)
    const [{ data: auth }, { data: presence }, { data: webDays }, { data: appDays }, { data: user }] = await Promise.all([
        supabase.auth.admin.getUserById(userId),
        selectMaybeSingle(supabase, 'user_presence', ['last_seen_at'] as const, { user_id: userId }),
        selectMany(supabase, 'user_active_days', ['day'] as const, { user_id: userId, day: { gte: since } }, { column: 'day', ascending: false }, 1),
        selectMany(supabase, 'app_build_days', ['day'] as const, { user_id: userId, day: { gte: since } }, { column: 'day', ascending: false }, 1),
        selectMaybeSingle(supabase, 'users', ['signed_up_at'] as const, { id: userId }),
    ])
    const email = auth?.user?.email
    if (email && isTeamAddress(email)) return 'team_account'
    const activeAt = lastActiveAt({
        lastSeenAt: presence?.last_seen_at ? new Date(presence.last_seen_at) : null,
        lastWebDay: webDays?.[0]?.day ? new Date(webDays[0].day) : null,
        lastAppDay: appDays?.[0]?.day ? new Date(appDays[0].day) : null,
        signedUpAt: user?.signed_up_at ? new Date(user.signed_up_at) : null,
    })
    return isInactive(activeAt, now) ? 'inactive' : null
}
