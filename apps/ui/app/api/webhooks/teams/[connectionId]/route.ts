import { isUuid } from '@rerun/contracts'
import { after } from 'next/server'
import { handleTeamsActivity, handleTeamsCardClick, mayBeForCoworker } from '@/app/api/_services/teams-inbound.service'
import { tenantOf, type TeamsActivity } from '@/lib/apps/teams/events'
import { isFromMicrosoft } from '@/lib/apps/teams/jwt'
import { TEAMS_APP_SLUG } from '@/lib/apps/teams/org-token'
import { CHANNEL_CONNECTION_COLUMNS } from '@/lib/apps/types'
import { claimNewDelivery, markDeliveryProcessed, releaseDelivery } from '@/lib/apps/webhook-deliveries'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// What Teams sends one coworker's bot. The token of the call proves it comes from Microsoft, for that bot;
// the bot being open to every organization, the tenant is checked too. Teams wants an answer within seconds
// and sends again otherwise, so a message is claimed, answered, then handled after the response. A click on a
// card is answered in the response itself.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const HANDLED = ['message', 'installationUpdate', 'conversationUpdate']

export async function POST(req: Request, { params }: { params: Promise<{ connectionId: string }> }): Promise<Response> {
    const { connectionId } = await params
    if (!isUuid(connectionId)) return new Response('Not found', { status: 404 })

    const supabase = createServiceRoleClient()
    const { data: connection } = await selectMaybeSingle(supabase, 'app_connections', [...CHANNEL_CONNECTION_COLUMNS, 'connected_by'] as const, { id: connectionId, app_slug: TEAMS_APP_SLUG })
    if (!connection?.provider_account_id) return new Response('Not found', { status: 404 })

    let activity: TeamsActivity
    try {
        activity = (await req.json()) as TeamsActivity
    } catch {
        return Response.json({ error: 'Not a Teams activity' }, { status: 400 })
    }
    if (!(await isFromMicrosoft({ authorization: req.headers.get('authorization'), botAppId: connection.provider_account_id, serviceUrl: activity?.serviceUrl }))) return Response.json({ error: 'Invalid token' }, { status: 401 })

    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['provider_team_id'] as const, { workspace_id: connection.workspace_id, app_slug: TEAMS_APP_SLUG })
    const tenantId = app?.provider_team_id
    if (!tenantId || tenantOf(activity) !== tenantId) return Response.json({ error: 'Another organization' }, { status: 403 })
    if (connection.status === 'deleted') return Response.json({ ok: true })

    if (activity.type === 'invoke' && activity.name === 'adaptiveCard/action') return Response.json(await handleTeamsCardClick(supabase, connection, tenantId, activity))

    if (!activity.id || !HANDLED.includes(activity.type ?? '')) return Response.json({ ok: true })
    if (activity.type === 'message' && !(await mayBeForCoworker(supabase, connection.id, tenantId, activity))) return Response.json({ ok: true })

    const deliveryId = `teams:${connection.id}:${activity.id}`
    if (!(await claimNewDelivery(supabase, deliveryId, TEAMS_APP_SLUG))) return Response.json({ duplicate: true })
    after(async () => {
        try {
            await handleTeamsActivity(supabase, connection, activity)
            await markDeliveryProcessed(supabase, deliveryId)
        } catch (err) {
            console.error(`[webhooks:teams] ${deliveryId} failed`, err)
            await releaseDelivery(supabase, deliveryId)
        }
    })
    return Response.json({ ok: true })
}
