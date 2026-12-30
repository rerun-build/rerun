import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { summarizeAttachments } from '@/lib/apps/attachments'
import { claimQuota, connectionScope, markNeedsReconnect } from '@/lib/apps/connections'
import type { LinkupEnvelope } from '@/lib/apps/linkup/envelope'
import { DAILY_WAKE_LIMIT, dayKey } from '@/lib/apps/quotas'
import { linkupApp, linkupSlugs } from '@/lib/apps/registry'
import { routedSubscribers, type SenderRouting } from '@/lib/apps/routing'
import { isAppSlug, type AppSlug } from '@/lib/apps/types'
import { repairAccountTrigger, type StoredTrigger } from '@/lib/apps/wake-triggers'
import { accessOfRow, CHAT_ACCESS_COLUMNS, wakesOnChatAndType, wakesOnKeywords } from '@/lib/apps/whatsapp/chat-access'
import { fireTrigger } from '@/lib/engine/client'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

// Linkup gives up on a delivery after 10 seconds, and every coworker is woken in parallel within it.
// The voice notes of the message are transcribed first, in a share of that time: past it the coworker
// wakes without the words rather than not at all.
const FIRE_TIMEOUT_MS = 8_000
const TRANSCRIBE_BUDGET_MS = 4_000
const MIN_FIRE_TIMEOUT_MS = 2_000

export type InboundConnection = { id: string; workspace_id: number; app_slug: AppSlug; label: string | null; provider_member_id: string | null; status: string; provider_webhook_secret: string | null }

// Linkup's account ids are unique across its platforms, so the account alone names the app among
// the Linkup ones.
export async function connectionForAccount(supabase: Client, accountId: string): Promise<InboundConnection | null> {
    const { data } = await selectMany(supabase, 'app_connections', ['id', 'workspace_id', 'app_slug', 'label', 'provider_member_id', 'status', 'provider_webhook_secret'] as const, { provider_account_id: accountId, app_slug: linkupSlugs(), status: { neq: 'deleted' } }, { column: 'created_at', ascending: false }, 1)
    const row = data?.[0]
    if (!row || !isAppSlug(row.app_slug)) return null
    return { ...row, app_slug: row.app_slug }
}

// A coworker that does not wake on messages chose its chats to read them, not to answer them: it
// takes none of them from anyone else.
async function senderRoutingOf(supabase: Client, connectionId: string, awake: { agent_id: string; allowed_chats: string[] | null }[]): Promise<SenderRouting> {
    const [{ data: routes }, { data: connection }] = await Promise.all([
        selectMany(supabase, 'app_connection_routes', ['sender_number', 'agent_id'] as const, { connection_id: connectionId }),
        selectMaybeSingle(supabase, 'app_connections', ['unlisted_agent_id', 'ignore_unlisted'] as const, { id: connectionId }),
    ])
    return {
        routes: (routes ?? []).map(route => ({ senderNumber: route.sender_number, agentId: route.agent_id })),
        chatRoutes: awake.flatMap(binding => (binding.allowed_chats ?? []).map(chatId => ({ chatId, agentId: binding.agent_id }))),
        unlistedAgentId: connection?.unlisted_agent_id ?? null,
        ignoreUnlisted: connection?.ignore_unlisted ?? false,
    }
}

async function wakeSubscribers(supabase: Client, connection: InboundConnection, event: string, envelope: LinkupEnvelope): Promise<number> {
    const startedAt = Date.now()
    const { data: app } = await selectMaybeSingle(supabase, 'workspace_apps', ['status'] as const, { workspace_id: connection.workspace_id, app_slug: connection.app_slug })
    if (app?.status !== 'active' || connection.status !== 'connected') return 0

    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['agent_id', 'wake_on_events', 'trigger_slug', 'trigger_token', ...CHAT_ACCESS_COLUMNS] as const, { connection_id: connection.id })
    const awake = (bindings ?? []).filter(binding => binding.wake_on_events.includes(event) && binding.trigger_slug && binding.trigger_token)
    const definition = linkupApp(connection.app_slug)
    const message = definition.chatAccess?.messageOf(envelope) ?? null
    const routed = definition.senderNumber && awake.length > 0 ? routedSubscribers(awake, await senderRoutingOf(supabase, connection.id, awake), definition.senderNumber(envelope), message?.chatId ?? null) : awake
    // What each coworker asked to be woken by: its chats and kinds of message now, its keywords once
    // the voice notes are words. Nothing it did not ask for reaches the model, and no voice note is
    // transcribed for nobody.
    const reached = message ? routed.filter(binding => wakesOnChatAndType(accessOfRow(binding), message)) : routed
    if (reached.length === 0) return 0

    const { data: agents } = await selectMany(supabase, 'agents', ['id', 'engine_agent_id', 'disabled_at'] as const, { id: reached.map(binding => binding.agent_id) })
    const agentById = new Map((agents ?? []).map(agent => [agent.id, agent]))
    const conn = await getWorkspaceConnection(connection.workspace_id)
    const attachments = await summarizeAttachments({
        accountId: envelope.account_id,
        connectionId: connection.id,
        attachments: envelope.event.attachments ?? [],
        base: definition.attachmentBase(envelope),
        budgetMs: TRANSCRIBE_BUDGET_MS,
        region: await workspaceAiRegion(connection.workspace_id),
    })
    const words = message ? [message.text, ...attachments.map(attachment => attachment.transcript ?? '')].join('\n') : ''
    const subscribers = message ? reached.filter(binding => wakesOnKeywords(accessOfRow(binding), words)) : reached
    if (subscribers.length === 0) return 0
    const body = JSON.stringify(definition.wakePayload(event, envelope, { label: connection.label, id: connection.provider_member_id }, attachments))
    const fireTimeoutMs = Math.max(MIN_FIRE_TIMEOUT_MS, FIRE_TIMEOUT_MS - (Date.now() - startedAt))
    const day = dayKey(new Date())

    const fired = await Promise.all(
        subscribers.map(async binding => {
            const agent = agentById.get(binding.agent_id)
            if (!agent?.engine_agent_id || agent.disabled_at) return false
            if (!(await claimQuota(supabase, connectionScope(connection.id), 'wake', [day], [DAILY_WAKE_LIMIT]))) return false
            const woken = { id: agent.id, workspace_id: connection.workspace_id, engine_agent_id: agent.engine_agent_id }
            const deadline = AbortSignal.timeout(fireTimeoutMs)
            const fire = ({ slug, token }: StoredTrigger) => fireTrigger(conn, woken.engine_agent_id, slug, { token, method: 'POST', query: '', contentType: 'application/json', body, bodyBytes: Buffer.byteLength(body, 'utf8') }, deadline)
            try {
                const outcome = await fire({ slug: binding.trigger_slug as string, token: binding.trigger_token as string })
                if (outcome.fired || outcome.status !== 404) return outcome.fired
                const trigger = await repairAccountTrigger(supabase, conn, woken, connection.id)
                console.warn(`[apps:${connection.app_slug}] the engine refused the trigger of agent ${agent.id}: ${trigger ? 'put back' : 'found paused, its events are switched off'}`)
                return trigger ? (await fire(trigger)).fired : false
            } catch (err) {
                console.warn(`[apps:${connection.app_slug}] could not wake agent ${agent.id}`, err instanceof Error ? err.message : err)
                return false
            }
        }),
    )
    return fired.filter(Boolean).length
}

// Handles one verified, deduplicated delivery. Throws only on what a retry could fix.
export async function handleLinkupEnvelope(supabase: Client, connection: InboundConnection, envelope: LinkupEnvelope): Promise<void> {
    const kind = linkupApp(connection.app_slug).envelopeKind(envelope)
    if (kind.kind === 'ignored') return

    if (kind.kind === 'disconnection') {
        if (connection.status === 'connected' || connection.status === 'paused') await markNeedsReconnect(supabase, connection, connection.app_slug, 'disconnected')
        return
    }

    // Not through updateConnection: updated_at is what the reconciliation measures an unpaid pause
    // from, and a busy inbox must not keep resetting it.
    if (connection.status === 'connected') {
        const { error } = await supabase.from('app_connections').update<ConnectionUpdate>({ last_event_at: new Date().toISOString() }).eq('id', connection.id)
        if (error) throw new Error(error.message)
    }
    const woken = await wakeSubscribers(supabase, connection, kind.event, envelope)
    await reportWorkspaceEvent(supabase, connection.workspace_id, 'app_event_fired', { app: connection.app_slug, event: kind.event, woken })
}
