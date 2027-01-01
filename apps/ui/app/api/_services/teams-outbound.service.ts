import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { teamsCardSealer } from '@/lib/apps/teams/card-sealer'
import { teamsCardOf } from '@/lib/apps/teams/cards'
import { serviceUrlOf } from '@/lib/apps/teams/chats'
import { botCredentialsOf } from '@/lib/apps/teams/connections'
import { sendCard, sendText, type BotLine } from '@/lib/apps/teams/connector'
import { parseChannelKey } from '@/lib/apps/teams/events'
import { TEAMS_APP_SLUG } from '@/lib/apps/teams/org-token'
import { teamsMessages } from '@/lib/apps/teams/text'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import { getRun } from '@/lib/engine/client'
import { trimSlash } from '@/lib/net/trim-slash'
import type { StoredNotification } from '@/lib/notifications/inbound'
import { conversationUrl } from '@/lib/webhooks/payload'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type RelayInput = { workspaceId: number; agent: { id: string; engine_agent_id: string | null }; conversationId: string; notification: StoredNotification }
type TeamsRelay = { line: BotLine; teamsConversationId: string; conversationUrl: string; brandName: string }

// The Teams conversation a run answers in, with what posting there takes. Null for a conversation that did
// not start in Teams, a run someone started in Rerun, or a coworker no longer in Teams.
async function teamsRelayOf(supabase: Client, { workspaceId, agent, conversationId, notification }: RelayInput): Promise<TeamsRelay | null> {
    const { data: session } = await selectMaybeSingle(supabase, 'sessions', ['channel', 'channel_run_id'] as const, { id: conversationId, agent_id: agent.id })
    const address = parseChannelKey(session?.channel)
    if (!address || !notification.runId || notification.runId !== session?.channel_run_id) return null
    const { data: bindings } = await selectMany(supabase, 'app_connection_agents', ['connection_id'] as const, { agent_id: agent.id, app_slug: TEAMS_APP_SLUG })
    if (!bindings?.length) return null
    const { data: connections } = await selectMany(supabase, 'app_connections', ['id', 'provider_account_id', 'provider_credentials'] as const, { id: bindings.map(binding => binding.connection_id), workspace_id: workspaceId, status: ['connected', 'paused'] }, undefined, 1)
    const connection = connections?.[0]
    const bot = connection && botCredentialsOf(connection)
    if (!bot) return null
    const [brand, serviceUrl] = await Promise.all([workspaceBrand(workspaceId), serviceUrlOf(supabase, connection.id)])
    return { line: { bot, serviceUrl }, teamsConversationId: address.conversationId, conversationUrl: conversationUrl(trimSlash(brandAppUrl(brand)), agent.id, conversationId), brandName: brand.name }
}

async function sayOutput(relay: TeamsRelay, { workspaceId, agent, notification }: RelayInput): Promise<void> {
    if (!agent.engine_agent_id || !notification.runId) return
    const run = await getRun(await getWorkspaceConnection(workspaceId), agent.engine_agent_id, notification.runId)
    for (const part of teamsMessages(run.output ?? '')) await sendText(relay.line, relay.teamsConversationId, part)
}

// The webhook only carries the first characters of an answer: the whole of it is read from the run.
async function relayRunEnd(relay: TeamsRelay, input: RelayInput): Promise<void> {
    const { kind } = input.notification
    if (kind === 'error') await sendText(relay.line, relay.teamsConversationId, `I could not finish this one. The conversation is in ${relay.brandName}: [open it](${relay.conversationUrl}).`)
    if (kind === 'done') await sayOutput(relay, input)
}

// A card the coworker raised: buttons when a click answers it, a link to the app otherwise.
async function relayCard(relay: TeamsRelay, input: RelayInput): Promise<void> {
    const { conversationId, notification } = input
    const { toolCallId, toolName, input: asked } = notification.metadata ?? {}
    if (typeof toolCallId !== 'string' || typeof toolName !== 'string') return
    const card = teamsCardOf({ toolName, toolCallId, input: asked && typeof asked === 'object' ? (asked as Record<string, unknown>) : {}, summary: notification.message, conversationId, conversationUrl: relay.conversationUrl, brandName: relay.brandName }, teamsCardSealer)
    if (!card) return
    // What the coworker wrote before it stopped to ask: the draft an approval is about. The card goes without it.
    await sayOutput(relay, input).catch(err => console.warn('[apps:teams] what came before a card was not posted', err instanceof Error ? err.message : err))
    await sendCard(relay.line, relay.teamsConversationId, card)
}

/**
 * What a conversation started in Teams has to say there, from the engine webhook: the answer once a run
 * ends, a card when the coworker waits on someone.
 */
export async function relayToTeams(supabase: Client, input: RelayInput): Promise<void> {
    const { event } = input.notification
    if (event !== 'agent.message.completed' && event !== 'agent.notification') return
    const relay = await teamsRelayOf(supabase, input)
    if (!relay) return
    if (event === 'agent.message.completed') await relayRunEnd(relay, input)
    else await relayCard(relay, input)
}
