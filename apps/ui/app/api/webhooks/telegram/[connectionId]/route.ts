import { after } from 'next/server'
import { handleTelegramUpdate } from '@/app/api/_services/telegram-inbound.service'
import { TELEGRAM_APP_SLUG } from '@/lib/apps/telegram/connections'
import type { TelegramUpdate } from '@/lib/apps/telegram/events'
import { claimNewDelivery, markDeliveryProcessed, releaseDelivery } from '@/lib/apps/webhook-deliveries'
import { secretMatches } from '@/lib/secure-compare'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// The updates of one coworker's bot. Telegram sends back, in a header, the secret the hub gave it with
// the webhook. It retries an update until it gets a 2xx, so the update is claimed, answered, then
// handled after the response: a voice note takes longer to transcribe than Telegram waits.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export async function POST(req: Request, { params }: { params: Promise<{ connectionId: string }> }): Promise<Response> {
    const { connectionId } = await params
    if (!UUID.test(connectionId)) return new Response('Not found', { status: 404 })

    const supabase = createServiceRoleClient()
    const { data: connection } = await selectMaybeSingle(supabase, 'app_connections', ['id', 'workspace_id', 'label', 'status', 'pause_reason', 'provider_account_id', 'provider_member_id', 'provider_credentials', 'provider_webhook_secret', 'connected_by'] as const, { id: connectionId, app_slug: TELEGRAM_APP_SLUG })
    if (!connection?.provider_webhook_secret) return new Response('Not found', { status: 404 })
    if (!secretMatches(req.headers.get('x-telegram-bot-api-secret-token'), connection.provider_webhook_secret)) return Response.json({ error: 'Invalid secret' }, { status: 401 })

    let update: TelegramUpdate
    try {
        update = (await req.json()) as TelegramUpdate
    } catch {
        return Response.json({ error: 'Not a Telegram update' }, { status: 400 })
    }
    if (typeof update?.update_id !== 'number' || connection.status === 'deleted') return Response.json({ ok: true })

    const deliveryId = `telegram:${connection.id}:${update.update_id}`
    if (!(await claimNewDelivery(supabase, deliveryId, TELEGRAM_APP_SLUG))) return Response.json({ duplicate: true })

    after(async () => {
        try {
            await handleTelegramUpdate(supabase, connection, update)
            await markDeliveryProcessed(supabase, deliveryId)
        } catch (err) {
            console.error(`[webhooks:telegram] ${deliveryId} failed`, err)
            await releaseDelivery(supabase, deliveryId)
        }
    })
    return Response.json({ ok: true })
}
