import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { canInBox, FOREMAN_AGENT_ID, type Approver, type MessageAuthor } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { actorPermissions, agentAccessFor, memberActor, type Actor, type AgentAccessRow } from '@/app/api/_auth/access'
import { personRunIn, personRunParams, type PersonRun } from '@/app/api/_auth/permissions'
import { ensureSessionRow } from '@/app/api/_services/chat.service'
import { NOT_ARCHIVED } from '@/app/api/_services/session-history.service'
import { approverOnlyRefusal, refusedForApprover, startPastDepartedApprover } from '@/app/api/_services/approver.service'
import { recordSessionParticipant } from '@/app/api/_services/notification-audience.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { continuesConversation } from '@/lib/apps/channel-conversation'
import type { AppSlug } from '@/lib/apps/types'
import { QUEUED_RETRY_DELAYS_MS, refusedAsArchived, startChat } from '@/lib/chat/start-chat'
import { discardBody } from '@/lib/net/discard-body'
import { turnRulesFor, workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// A turn of a coworker started from a chat app (Slack, Telegram): which conversation the message goes
// to, and the run it starts with the rights of whoever wrote.

type Client = SupabaseClient<Database>
type SessionUpdate = Database['public']['Tables']['sessions']['Update']
type ConnectionUpdate = Database['public']['Tables']['app_connections']['Update']

// `key` is the session's `channel`: the conversation's address in the app.
export type ChannelConversation = { rowId: string | null; engineSessionId: string | null; key: string; archived: boolean }

// A thread keeps its one conversation, archived or not.
export async function conversationAt(supabase: Client, agentId: string, key: string): Promise<ChannelConversation> {
    const { data } = await selectMaybeSingle(supabase, 'sessions', ['id', 'engine_session_id', 'archived_at'] as const, { agent_id: agentId, channel: key })
    return { rowId: data?.id ?? null, engineSessionId: data?.engine_session_id ?? null, key, archived: !!data?.archived_at }
}

// A chat with no thread to hold on to continues its last conversation under `prefix` unless it went
// quiet; a conversation archived in the app is left there, and the next message starts another under
// `newKey`.
export async function recentConversation(supabase: Client, agentId: string, prefix: string, newKey: string, now: Date): Promise<ChannelConversation> {
    const { data: recent } = await selectMany(supabase, 'sessions', ['id', 'engine_session_id', 'channel', 'last_message_at', 'updated_at'] as const, { agent_id: agentId, channel: { ilike: `${prefix}%` }, ...NOT_ARCHIVED }, { column: 'updated_at', ascending: false }, 1)
    const last = recent?.[0]
    if (last && continuesConversation(last.last_message_at ?? last.updated_at, now)) return { rowId: last.id, engineSessionId: last.engine_session_id, key: last.channel as string, archived: false }
    return { rowId: null, engineSessionId: null, key: newKey, archived: false }
}

// A member who wrote acts with their role, in the Box of the coworker. One whose role does not let them
// talk to it there writes as anyone else of the app does: the coworker keeps the rights of its Box.
async function memberRun(member: Actor, agent: AgentAccessRow): Promise<PersonRun> {
    const access = await agentAccessFor(member, agent)
    if (!canInBox(actorPermissions(member), 'coworkers.use', access)) return {}
    return personRunIn(await personRunParams(member), access)
}

// Someone of the app who is not a member is one of the organization's clients as much as any.
async function setupHiddenFrom(member: Actor | null, workspaceId: number): Promise<boolean> {
    if (member) return (await turnRulesFor(member)).privateSetup
    return (await workspaceFeaturesOf(workspaceId)).coworkerConfig === 'hidden'
}

// The coworkers a run woken from a chat app may call: everyone in the Box for a member, as in the app;
// for someone who is not a member, only the coworkers of its own Box.
export async function callableFromChannel(supabase: Client, workspaceId: number, spaceId: string | null): Promise<string[]> {
    const { data } = await selectMany(supabase, 'agents', ['engine_agent_id'] as const, { workspace_id: workspaceId, space_id: spaceId ?? { isNull: true } })
    return [...(data ?? []).flatMap(agent => (agent.engine_agent_id ? [agent.engine_agent_id] : [])), FOREMAN_AGENT_ID]
}

export type ChannelTurn = {
    app: AppSlug
    connectionId: string
    workspaceId: number
    agent: { id: string; kind: AgentAccessRow['kind']; space_id: string | null; engine_agent_id: string }
    conversation: ChannelConversation
    message: string
    title: string
    // Set only for a member of the workspace the app vouched for.
    author?: MessageAuthor
    // What woke the coworker, for the analytics.
    reason: string
    now: Date
}

export type ChannelTurnOutcome = { kind: 'started'; rowId: string | null } | { kind: 'archived' } | { kind: 'awaited'; refusal: string } | { kind: 'busy' }

/**
 * Starts the coworker's run on a message from a chat app and ties the conversation to its address
 * there, so the answer goes back to it once the run ends. Throws when the engine could not take it:
 * the app does not deliver the message again once answered, so the caller tells the person.
 */
export async function startChannelTurn(supabase: Client, turn: ChannelTurn): Promise<ChannelTurnOutcome> {
    const { agent, conversation, author } = turn
    const conn = await getWorkspaceConnection(turn.workspaceId)
    const [boxCoworkers, member] = await Promise.all([callableFromChannel(supabase, turn.workspaceId, agent.space_id), author ? memberActor(turn.workspaceId, author.id) : null])
    const [person, privateSetup]: [PersonRun, boolean] = await Promise.all([member ? memberRun(member, { workspace_id: turn.workspaceId, kind: agent.kind, space_id: agent.space_id }) : {}, setupHiddenFrom(member, turn.workspaceId)])
    // Within the coworkers of the Box the app reaches, and of those the member reaches.
    const callableAgentIds = person.callableAgentIds ? boxCoworkers.filter(id => person.callableAgentIds!.includes(id)) : boxCoworkers
    const res = await startPastDepartedApprover(conn, agent.engine_agent_id, () => startChat(conn, agent.engine_agent_id, { message: turn.message, sessionId: conversation.engineSessionId ?? undefined, source: 'api', author, ...person, callableAgentIds, ...(privateSetup ? { privateSetup } : {}) }, QUEUED_RETRY_DELAYS_MS))
    const archived = await refusedAsArchived(res)
    const awaited: Approver | null = await refusedForApprover(res)
    discardBody(res)
    if (!res.ok && res.status !== 409 && !awaited) throw new Error(`The engine refused the ${turn.app} message: ${res.status}`)

    // The machine holds it archived while the hub did not.
    if (archived) return { kind: 'archived' }
    // The conversation waits on an approval addressed to someone else: only they answer it.
    if (awaited) return { kind: 'awaited', refusal: (await approverOnlyRefusal(awaited, turn.workspaceId)).error }
    if (res.status === 409) return { kind: 'busy' }

    const engineSessionId = res.headers.get('x-session-id') ?? conversation.engineSessionId
    const rowId = conversation.rowId ?? (engineSessionId ? await ensureSessionRow(agent.id, engineSessionId, turn.title, { source: 'api', status: 'working' }) : null)
    if (rowId) {
        const { error } = await supabase.from('sessions').update<SessionUpdate>({ channel: conversation.key, channel_run_id: res.headers.get('x-run-id') }).eq('id', rowId)
        if (error) console.error(`[apps:${turn.app}] could not tie the conversation to its chat`, error)
    }
    if (rowId && author) await recordSessionParticipant(rowId, author.id)
    await supabase.from('app_connections').update<ConnectionUpdate>({ last_event_at: turn.now.toISOString() }).eq('id', turn.connectionId)
    await reportWorkspaceEvent(supabase, turn.workspaceId, 'app_event_fired', { app: turn.app, event: turn.reason, woken: 1 })
    return { kind: 'started', rowId }
}
