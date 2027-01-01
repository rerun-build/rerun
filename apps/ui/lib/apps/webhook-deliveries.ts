import { DAY_MS, reportBestEffortFailure } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import type { AppSlug } from '@/lib/apps/types'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type WebhookEventInsert = Database['public']['Tables']['app_webhook_events']['Insert']
type WebhookEventUpdate = Database['public']['Tables']['app_webhook_events']['Update']

const UNIQUE_VIOLATION = '23505'

// Claimed before the handler runs and stamped after it succeeds, like stripe_events: a duplicate of
// a processed delivery is dropped, a retry of one whose handler crashed runs again.
export async function claimDelivery(supabase: Client, eventId: string, slug: AppSlug): Promise<boolean> {
    const { error } = await supabase.from('app_webhook_events').insert<WebhookEventInsert>({ event_id: eventId, app_slug: slug })
    if (!error) return true
    const { data } = await selectMaybeSingle(supabase, 'app_webhook_events', ['processed_at'] as const, { event_id: eventId })
    return !data?.processed_at
}

// Only a delivery never seen before: for a provider that redelivers while the first one may still be
// running.
export async function claimNewDelivery(supabase: Client, eventId: string, slug: AppSlug): Promise<boolean> {
    const { error } = await supabase.from('app_webhook_events').insert<WebhookEventInsert>({ event_id: eventId, app_slug: slug })
    return !error
}

// A delivery never seen before, or one whose claim was left unstamped for longer than `staleAfterMs`
// (its run died before it could release it): a retry while the first run may still be going is
// dropped, a retry of a dead one runs. Two retries racing for a stale claim, one wins.
export async function claimDeliveryOnce(supabase: Client, eventId: string, slug: AppSlug | 'email', staleAfterMs: number): Promise<boolean> {
    const { error } = await supabase.from('app_webhook_events').insert<WebhookEventInsert>({ event_id: eventId, app_slug: slug })
    if (!error) return true
    if (error.code !== UNIQUE_VIOLATION) throw new Error(`Failed to claim the delivery ${eventId}: ${error.message}`)
    const { data: claim, error: readError } = await selectMaybeSingle(supabase, 'app_webhook_events', ['processed_at', 'received_at'] as const, { event_id: eventId })
    if (readError) throw new Error(`Failed to read the claim of the delivery ${eventId}: ${readError.message}`)
    if (!claim || claim.processed_at || Date.now() - Date.parse(claim.received_at) < staleAfterMs) return false
    const { data: taken, error: takeError } = await supabase
        .from('app_webhook_events')
        .update<WebhookEventUpdate>({ received_at: new Date().toISOString() })
        .eq('event_id', eventId)
        .eq('received_at', claim.received_at)
        .is('processed_at', null)
        .select('event_id')
        .maybeSingle()
    if (takeError) throw new Error(`Failed to take back the delivery ${eventId}: ${takeError.message}`)
    return !!taken
}

export async function markDeliveryProcessed(supabase: Client, eventId: string): Promise<void> {
    const { error } = await supabase.from('app_webhook_events').update<WebhookEventUpdate>({ processed_at: new Date().toISOString() }).eq('event_id', eventId)
    if (error) reportBestEffortFailure(error, 'webhook delivery not stamped', { eventId })
}

// Slack redelivers for an hour, Teams for minutes, Telegram for a day at most: an older claim guards nothing.
export async function purgeOldDeliveries(supabase: Client, slug: AppSlug, now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - DAY_MS).toISOString()
    const { count, error } = await supabase.from('app_webhook_events').delete({ count: 'exact' }).eq('app_slug', slug).lt('received_at', cutoff)
    if (error) throw new Error(error.message)
    return count ?? 0
}

// Unreleased, the provider's retry of this delivery is dropped as a duplicate.
export async function releaseDelivery(supabase: Client, eventId: string): Promise<void> {
    const { error } = await supabase.from('app_webhook_events').delete().eq('event_id', eventId)
    if (error) reportBestEffortFailure(error, 'webhook delivery not released', { eventId })
}
