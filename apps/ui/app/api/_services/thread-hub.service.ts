import { assertAgentAccess, workspaceActor, type Actor, type UserActor } from '@/app/api/_auth/access'
import { personRunIn, personRunParams } from '@/app/api/_auth/permissions'
import { isConversationId } from '@/lib/chat/conversation-id'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { sendTurn } from '@/lib/chat/send-turn'
import { assertTakesNote, GENERAL_THREAD, notePosted, noteRefusal, noteTextOf } from '@/lib/chat/thread-note'
import { getSession, getSessionMessages } from '@/lib/engine/client'
import { memberContext } from '@/lib/foreman/checkin-context'
import { asString, requireString } from '@/lib/mcp/args'
import { transcriptPage } from '@/lib/mcp/transcript-view'
import { discardBody } from '@/lib/net/discard-body'
import { turnRulesFor } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { SHOWN_CONVERSATIONS_MAX, agentKindPolicy, buildThreadNoteMessage, isScheduledSource, isUuid, type ConversationLink, type SessionHistoryEntry } from '@rerun/contracts'
import { findGeneralSession, resolveAgentTarget } from './chat.service'
import { adoptEngineSession, archiveConversation } from './conversation.service'
import { messageAuthorOf } from './me.service'
import { listAgentSessions, listArchivedAgentSessions, ownerFilterOf } from './session-history.service'

const THREAD_TOOLS = new Set(['list_threads', 'read_thread', 'write_thread', 'archive_thread', 'show_conversations'])

const notYours = (sessionId: string) => new Error(`No thread ${sessionId} of yours. rerun_hub_list_threads gives them.`)

// Enough of the message that opened a thread to tell it from its neighbours.
const FIRST_MESSAGE_PREVIEW = 160

export function isThreadHubTool(name: string): boolean {
    return THREAD_TOOLS.has(name)
}

// A coworker reads, writes in and tidies its own threads, as the workspace: those of another coworker are not its to touch.
// `caller`: who the run speaks for, a member only on a turn they wrote.
export async function dispatchThreadHubTool(callerAgentId: string, workspaceId: number, name: string, args: Record<string, unknown>, caller: Actor = workspaceActor(workspaceId)): Promise<unknown> {
    const actor = workspaceActor(workspaceId)
    if (name === 'list_threads') return listThreads(callerAgentId, actor, args)
    if (name === 'show_conversations') {
        const sessionIds = shownListOf(args.sessionIds, 'sessionIds', 'a list of the sessionId of each thread, from rerun_hub_list_threads').map(id => requireString(id, 'sessionIds[]'))
        const shown = await showConversations(actor, sessionIds.map(sessionId => ({ agentId: callerAgentId, sessionId })), { listedBy: 'rerun_hub_list_threads', namesCoworkers: false })
        const currentSessionId = asString(args.currentSessionId)
        return currentSessionId && !(await readInTheApp(callerAgentId, currentSessionId)) ? { ...shown, next: NAMED_NEXT } : shown
    }

    const sessionId = requireString(args.sessionId, 'sessionId')
    if (name === 'read_thread') return readThread(callerAgentId, sessionId, args, caller)
    if (name === 'write_thread') return writeThread(callerAgentId, sessionId, args, caller)
    if (sessionId === args.currentSessionId) throw new Error('This is the thread you are working in: it cannot be archived from inside.')
    const { data: row } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['id', 'kind', 'source', 'status', 'archived_at'] as const, { agent_id: callerAgentId, engine_session_id: sessionId })
    if (row?.kind === 'general') throw new Error('General is never archived.')
    if (row?.archived_at) return { sessionId, archived: true }
    if (row?.status === 'working') throw new Error('This thread is still running: let it finish first.')
    if (row && isScheduledSource(row.source) && args.automation !== true) throw new Error('A scheduled task or a trigger opened this thread: archive it only when the person asked for exactly that, with automation: true.')

    const conversationId = row?.id ?? (await adoptEngineOnlyThread(callerAgentId, sessionId, actor))
    if (!conversationId) throw notYours(sessionId)
    await archiveConversation(conversationId, actor)
    return { sessionId, archived: true }
}

// A thread is named by its row (what the app copies) or by the engine's id (what rerun_hub_list_threads
// gives). It is read for a member who wrote this turn, the coworker's threads being shared by those who
// reach it, except one another member holds, refused as if it did not exist. A run nobody wrote (Telegram,
// someone of Slack who is no member, a routine, a trigger, a mail) reads only its own thread.
async function readThread(callerAgentId: string, sessionId: string, args: Record<string, unknown>, caller: Actor) {
    if (caller.kind !== 'user') throw new Error('Another thread is read only in a conversation with a member of the workspace: here, read what was said with conversation_read.')
    const { row: target, engineSessionId } = await threadReachedBy(caller, callerAgentId, sessionId)
    if (engineSessionId === asString(args.currentSessionId)) throw new Error('This is the thread you are working in: read it with conversation_read.')
    const { conn, engineAgentId } = await resolveAgentTarget(callerAgentId, 'use', caller)
    // A thread another coworker opened on this one has no row until someone opens it in the app.
    if (!target && !(await getSession(conn, engineAgentId, engineSessionId))) throw notYours(sessionId)
    const messages = transformEngineMessages(await getSessionMessages(conn, engineAgentId, engineSessionId))
    return { sessionId, ...transcriptPage(messages, args) }
}

const REACHED_COLUMNS = ['id', 'engine_session_id', 'owner_user_id', 'source', 'status', 'channel', 'archived_at'] as const

// The row is null for a thread the machine holds alone.
async function threadReachedBy(caller: UserActor, callerAgentId: string, sessionId: string) {
    const byRow = isConversationId(sessionId)
    const { data: row, error } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', REACHED_COLUMNS, { agent_id: callerAgentId, ...(byRow ? { id: sessionId } : { engine_session_id: sessionId }) })
    if (error) throw error
    const engineSessionId = row?.engine_session_id || (byRow ? null : sessionId)
    if (!engineSessionId || (row?.owner_user_id && row.owner_user_id !== caller.userId)) throw notYours(sessionId)
    return { row, engineSessionId }
}

// A note the coworker leaves in another thread of its own, for the member who asked. It starts a run
// there in that member's name, which the tool does not wait for.
async function writeThread(callerAgentId: string, sessionId: string, args: Record<string, unknown>, caller: Actor) {
    if (caller.kind !== 'user') throw new Error('Another thread is written in only when a member of the workspace asks for it in a conversation: here, say it in your answer.')
    const message = noteTextOf(args)
    const fromSessionId = requireString(args.currentSessionId, 'currentSessionId')
    const general = sessionId === GENERAL_THREAD ? await findGeneralSession(callerAgentId) : null
    if (sessionId === GENERAL_THREAD && !general) throw new Error('Nobody has opened General with you yet: there is nothing to write in.')

    const { row, engineSessionId } = await threadReachedBy(caller, callerAgentId, general?.engineSessionId ?? sessionId)
    if (engineSessionId === fromSessionId) throw new Error('This is the thread you are working in: write it in your answer.')
    if (row) assertTakesNote(row)

    const ctx = await memberContext(caller.workspaceId, caller.userId)
    if (!ctx) throw new Error('The member who asked is no longer in the workspace.')
    const target = await resolveAgentTarget(callerAgentId, 'coworkers.use', caller)
    const conversationId = row?.id ?? (await adoptEngineOnlyThread(callerAgentId, engineSessionId, workspaceActor(caller.workspaceId)))
    if (!conversationId) throw notYours(sessionId)

    const res = await sendTurn({
        target,
        text: buildThreadNoteMessage({ fromSessionId, text: message }),
        threadNote: true,
        sender: caller,
        author: await messageAuthorOf(ctx),
        queued: true,
        engine: async () => {
            const [rules, person] = await Promise.all([turnRulesFor(caller, ctx.workspace), personRunParams(caller)])
            return { ...(rules.privateSetup ? { privateSetup: true } : {}), ...personRunIn(person, target.access) }
        },
        conversationId,
        engineSessionId,
        open: async () => conversationId,
        preview: null,
        log: `agent=${callerAgentId} source=thread_note`,
    })
    if (!res.ok) throw await noteRefusal(res)
    // The engine keeps the run going on its side: leaving the stream reads as one reader leaving.
    discardBody(res)
    return notePosted(sessionId)
}

async function listThreads(agentId: string, actor: Actor, args: Record<string, unknown>) {
    const query = asString(args.query)?.trim() || undefined
    if (args.archived === true) {
        const archived = await listArchivedAgentSessions(agentId, actor, query)
        return { threads: archived.entries.map(entry => threadView(entry, true)), archivedTotal: archived.total }
    }
    const page = await listAgentSessions(agentId, actor, 'all', asString(args.before), query ? { query } : {})
    return { threads: page.entries.filter(entry => entry.kind === 'thread').map(entry => threadView(entry, !!query)), before: page.before }
}

function firstMessagePreview(message: string | null | undefined): string | undefined {
    return message?.trim().slice(0, FIRST_MESSAGE_PREVIEW) || undefined
}

// The message that opened each thread tells search results apart; a plain page goes without it.
function threadView(entry: SessionHistoryEntry, withFirstMessage: boolean) {
    const firstMessage = withFirstMessage ? firstMessagePreview(entry.firstMessage) : undefined
    return {
        sessionId: entry.engineSessionId,
        title: entry.title,
        source: entry.source,
        status: entry.status,
        ...(entry.outcome ? { outcome: entry.outcome } : {}),
        ...(entry.automationName ? { automation: entry.automationName } : {}),
        ...(firstMessage ? { firstMessage } : {}),
        ...(entry.archivedAt ? { archived: true } : {}),
        updatedAt: entry.updatedAt,
    }
}

function shownListOf(value: unknown, field: string, shape: string): unknown[] {
    if (!Array.isArray(value) || value.length === 0) throw new Error(`Pass ${field}: ${shape}.`)
    if (value.length > SHOWN_CONVERSATIONS_MAX) throw new Error(`At most ${SHOWN_CONVERSATIONS_MAX} conversations at once: keep the best matches.`)
    return value
}

// The Chief of Staff points at its own threads with the member ({ agentId: "foreman", sessionId: the
// conversationId }) or at a coworker's conversations ({ agentId, sessionId: the engine's }), as
// list_conversations gives them. Never another member's with it.
export async function showMemberConversations(actor: Actor, args: Record<string, unknown>) {
    const items = shownListOf(args.conversations, 'conversations', 'a list of { agentId, sessionId }, as list_conversations gives them').map((item, index) => {
        const target = (item ?? {}) as Record<string, unknown>
        return { agentId: requireString(target.agentId, `conversations[${index}].agentId`), sessionId: requireString(target.sessionId, `conversations[${index}].sessionId`) }
    })
    return showConversations(actor, items, { listedBy: 'list_conversations', namesCoworkers: true })
}

const SHOWN_COLUMNS = ['id', 'engine_session_id', 'kind', 'title', 'updated_at', 'first_message', 'automation_name', 'archived_at'] as const

// Told in the description, both models still listed every title again under the cards (RER-1650).
const SHOWN_NEXT = 'The person sees each one as a card with its title, date and first message: end your answer here, without listing them again. On a phone call, also say their titles out loud.'

const NAMED_NEXT = 'No card is drawn where this conversation is read: write each one in your answer, its title and its date, the best match first.'

// Where no card is drawn: Slack or Telegram (a `channel`), an assistant through the API or the MCP
// server, another coworker that called this one, and a session the app never mirrored.
const READ_OUTSIDE_THE_APP = new Set<string>(['api', 'agent', 'delegate'])

async function readInTheApp(agentId: string, engineSessionId: string): Promise<boolean> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['channel', 'source'] as const, { agent_id: agentId, engine_session_id: engineSessionId })
    if (error) throw error
    return !!data && !data.channel && !READ_OUTSIDE_THE_APP.has(data.source ?? 'dashboard')
}

// What the chat draws as cards, in the order asked. A conversation another coworker opened lives on
// the machine alone until someone opens it: its row is written first, as opening it in the app does.
// `namesCoworkers`: the Chief of Staff's cards say whose conversation each one is.
async function showConversations(actor: Actor, items: { agentId: string; sessionId: string }[], { listedBy, namesCoworkers }: { listedBy: string; namesCoworkers: boolean }): Promise<{ status: 'shown'; conversations: ConversationLink[]; next: string }> {
    const supabase = createServiceRoleClient()
    const unique = [...new Map(items.map(item => [`${item.agentId}:${item.sessionId}`, item])).values()]
    const conversations = await Promise.all(
        unique.map(async ({ agentId, sessionId }): Promise<ConversationLink> => {
            const { agent } = await assertAgentAccess(agentId, 'use', actor)
            const owner = ownerFilterOf(agent, actor)
            const ownedByTheMember = agentKindPolicy(agent.kind).conversations === 'per-member'
            const match = ownedByTheMember ? { id: sessionId } : { engine_session_id: sessionId }
            const read = async () => {
                if (!owner || (ownedByTheMember && !isUuid(sessionId))) return null
                const { data, error } = await selectMaybeSingle(supabase, 'sessions', SHOWN_COLUMNS, { agent_id: agent.id, ...owner.filter, ...match })
                if (error) throw error
                return data
            }
            let row = await read()
            if (!row && !ownedByTheMember && owner && (await adoptEngineOnlyThread(agent.id, sessionId, actor))) row = await read()
            if (!row) throw new Error(`No conversation ${sessionId} there. ${listedBy} gives them.`)
            if (row.kind === 'general') throw new Error('General is always open in its own tab: show threads only.')
            const coworker = namesCoworkers && !ownedByTheMember ? await coworkerOf(agent.id) : null
            return {
                id: row.id,
                title: row.title,
                updatedAt: row.updated_at,
                firstMessage: firstMessagePreview(row.first_message) ?? null,
                automationName: row.automation_name,
                archived: !!row.archived_at,
                ...(coworker ? { coworker } : {}),
            }
        })
    )
    return { status: 'shown', conversations, next: SHOWN_NEXT }
}

async function coworkerOf(agentRowId: string): Promise<{ agentId: string; name: string } | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'agents', ['id', 'name'] as const, { id: agentRowId })
    if (error) throw error
    return data ? { agentId: data.id, name: data.name } : null
}

// A thread another coworker opened on this one gets its row first, under the title the machine holds.
// Null when the machine has no such session.
async function adoptEngineOnlyThread(agentId: string, sessionId: string, actor: Actor): Promise<string | null> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
    const session = await getSession(conn, engineAgentId, sessionId)
    return session ? adoptEngineSession(agentId, sessionId, session.title, actor) : null
}
