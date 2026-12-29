import 'server-only'

import { CONVERSATION_BULK_MAX, FOREMAN_AGENT_ID, type ConversationTarget, type SessionHistoryEntry } from '@rerun/contracts'

import { agentRowIdOfAnyId, assertRunInReach, keepVisible, runSessionsInReach, visibleAgentIds, type Actor } from '@/app/api/_auth/access'
import { conversationTitleOf } from '@/lib/chat/session-title'
import { cancelRun, getRun } from '@/lib/engine/client'
import { dispatchInboxTool } from '@/lib/foreman/inbox-tools'
import { asString, requireConfirmation, requireString } from '@/lib/mcp/args'
import { projectRun } from '@/lib/mcp/run-projection'
import { transcriptPage } from '@/lib/mcp/transcript-view'
import { resolveRunTarget } from './chat.service'
import { archiveConversation, deleteConversation, readSessionTranscript, restoreConversation, searchConversationsAs } from './conversation.service'
import { renameSession } from './conversation-rename.service'
import { archiveConversations, deleteConversations, restoreConversations, type BulkOutcome } from './conversation-bulk.service'
import { listAgentSessions, listArchivedAgentSessions } from './session-history.service'
import { dispatchPublishTool } from './mcp-publish.service'
import { readTeamStatus } from './team-status.service'

// `sessionId` is what send_message takes to continue it: the engine's id for a coworker, the
// conversation's own for the Chief of Staff, whose turns go through the member's row.
function conversationView(entry: SessionHistoryEntry) {
    return {
        // A conversation another coworker opened lives on the machine alone until someone opens it in the app.
        conversationId: entry.id,
        sessionId: entry.agentId === FOREMAN_AGENT_ID ? entry.id : entry.engineSessionId,
        title: entry.title,
        status: entry.status,
        kind: entry.kind,
        source: entry.source,
        ...(entry.originAgentName ? { openedBy: entry.originAgentName } : {}),
        ...(entry.automationName ? { automation: entry.automationName } : {}),
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        ...(entry.archivedAt ? { archivedAt: entry.archivedAt } : {}),
    }
}

async function listConversations(actor: Actor, args: Record<string, unknown>) {
    const agentId = requireString(args.agentId, 'agentId')
    const before = asString(args.before)
    const query = asString(args.query)?.trim() || undefined
    const [page, archived] = await Promise.all([listAgentSessions(agentId, actor, 'all', before, query ? { query } : {}), args.includeArchived === true && !before ? listArchivedAgentSessions(agentId, actor, query) : null])
    return { conversations: [...page.entries, ...(archived?.entries ?? [])].map(conversationView), before: page.before, ...(archived ? { archivedTotal: archived.total } : {}) }
}

const GENERAL_REFUSED = 'General, the conversation every coworker opens on, is never archived nor deleted.'

async function renameConversationTool(actor: Actor, args: Record<string, unknown>) {
    const conversationId = requireString(args.conversationId, 'conversationId')
    const title = conversationTitleOf(requireString(args.title, 'title'))
    if (!title) throw new Error('Pass a title: the new name of the conversation, not blank.')
    if (!(await renameSession(conversationId, title, actor))) throw new Error('General, the conversation every coworker opens on, keeps its name.')
    return { conversationId, title }
}

async function archiveConversationTool(actor: Actor, args: Record<string, unknown>) {
    const conversationId = requireString(args.conversationId, 'conversationId')
    if (!(await archiveConversation(conversationId, actor))) throw new Error(GENERAL_REFUSED)
    return { conversationId, archived: true }
}

async function restoreConversationTool(actor: Actor, args: Record<string, unknown>) {
    const conversationId = requireString(args.conversationId, 'conversationId')
    if (!(await restoreConversation(conversationId, actor))) throw new Error(GENERAL_REFUSED)
    return { conversationId, archived: false }
}

async function deleteConversationTool(actor: Actor, args: Record<string, unknown>) {
    const conversationId = requireString(args.conversationId, 'conversationId')
    requireConfirmation(args, 'the conversation and everything said in it')
    if (!(await deleteConversation(conversationId, actor))) throw new Error(GENERAL_REFUSED)
    return { conversationId, deleted: true }
}

// An agentId names the coworker by its row or by its engine id, as the top-level one of every tool does.
async function conversationTargetsOf(actor: Actor, args: Record<string, unknown>): Promise<ConversationTarget[]> {
    if (!Array.isArray(args.conversations) || args.conversations.length === 0) throw new Error('Pass conversations: a list of { conversationId }, or { agentId, sessionId } for one without a conversationId.')
    if (args.conversations.length > CONVERSATION_BULK_MAX) throw new Error(`At most ${CONVERSATION_BULK_MAX} conversations at once: call again with the rest.`)
    return Promise.all(
        args.conversations.map(async (item: unknown, index): Promise<ConversationTarget> => {
            const target = (item ?? {}) as Record<string, unknown>
            const conversationId = asString(target.conversationId)
            if (conversationId) return { conversationId }
            const agentId = requireString(target.agentId, `conversations[${index}].agentId`)
            return { agentId: await agentRowIdOfAnyId(agentId, actor.workspaceId), sessionId: requireString(target.sessionId, `conversations[${index}].sessionId`) }
        })
    )
}

// A conversation refused before it had a conversationId is named the way it was asked.
const askedAs = (target: ConversationTarget) => ('conversationId' in target ? {} : { agentId: target.agentId, sessionId: target.sessionId })

function bulkView(outcomes: BulkOutcome[], done: string) {
    const refused = outcomes.flatMap(outcome => (outcome.done ? [] : [{ conversationId: outcome.conversationId, ...(outcome.conversationId ? {} : askedAs(outcome.target)), reason: outcome.error === undefined ? GENERAL_REFUSED : outcome.error instanceof Error ? outcome.error.message : String(outcome.error) }]))
    return { [done]: outcomes.flatMap(outcome => (outcome.done ? [outcome.conversationId] : [])), ...(refused.length > 0 ? { refused } : {}) }
}

async function archiveConversationsTool(actor: Actor, args: Record<string, unknown>) {
    return bulkView(await archiveConversations(await conversationTargetsOf(actor, args), actor, { spareWorkingChiefOfStaff: true }), 'archived')
}

async function restoreConversationsTool(actor: Actor, args: Record<string, unknown>) {
    return bulkView(await restoreConversations(await conversationTargetsOf(actor, args), actor), 'restored')
}

async function deleteConversationsTool(actor: Actor, args: Record<string, unknown>) {
    const targets = await conversationTargetsOf(actor, args)
    requireConfirmation(args, `${targets.length} conversations and everything said in them`)
    return bulkView(await deleteConversations(targets, actor, { spareWorkingChiefOfStaff: true }), 'deleted')
}

async function readConversation(actor: Actor, args: Record<string, unknown>) {
    const conversationId = requireString(args.conversationId, 'conversationId')
    const { messages, updatedAt } = await readSessionTranscript(conversationId, actor)
    return { conversationId, updatedAt, ...transcriptPage(messages, args) }
}

async function searchConversations(actor: Actor, args: Record<string, unknown>) {
    const query = asString(args.query) ?? ''
    const agentId = asString(args.agentId)
    if (!query.trim() && !agentId) throw new Error('Pass a query, an agentId, or both.')
    const hits = await searchConversationsAs(actor, query, agentId)
    return { conversations: hits.map(hit => ({ conversationId: hit.id, agentId: hit.agentId, title: hit.title, status: hit.status, updatedAt: hit.updatedAt })) }
}

// The engine stops only this run: work it dispatched to another coworker without waiting is a run of
// its own and keeps going (RER-678). Read here rather than left to the caller, who would answer
// "stopped" without looking.
async function coworkersStillWorking(actor: Actor) {
    const [status, visible] = await Promise.all([readTeamStatus(actor.workspaceId), visibleAgentIds(actor)])
    return keepVisible(status.agents, visible, agent => agent.id)
        .filter(agent => agent.status === 'working')
        .map(agent => ({ agentId: agent.id, name: agent.name, runIds: agent.running.map(run => run.runId) }))
}

// The same reach as get_run: a run of a coworker whose conversations are each member's own is the
// member's whose conversation it ran in.
async function cancelAgentRun(actor: Actor, args: Record<string, unknown>) {
    const agentId = requireString(args.agentId, 'agentId')
    const runId = requireString(args.runId, 'runId')
    const { conn, engineAgentId } = await resolveRunTarget(agentId, 'use', actor)
    const run = await getRun(conn, engineAgentId, runId)
    assertRunInReach(await runSessionsInReach(agentId, [run.sessionId], actor), run)
    if (run.status !== 'running') return { ...projectRun(run), cancelled: false, note: `This run already ended (${run.status}): nothing to stop.` }
    await cancelRun(conn, engineAgentId, runId)
    const [stopped, stillWorking] = await Promise.all([getRun(conn, engineAgentId, runId), coworkersStillWorking(actor).catch(() => null)])
    return {
        ...projectRun(stopped),
        cancelled: true,
        ...(stillWorking ? { stillWorking } : {}),
        ...(stillWorking?.length ? { note: 'Only this run stopped: the coworkers in stillWorking are still at work. Name them as still working, without saying why: nothing here tells which of them this run handed work to. Stop their runs with cancel_run too only when the user asked to stop everything.' } : {}),
    }
}

// Chained after the knowledge tools: the published pages come next.
export async function dispatchConversationTool(actor: Actor, name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
        case 'list_conversations':
            return listConversations(actor, args)
        case 'read_conversation':
            return readConversation(actor, args)
        case 'search_conversations':
            return searchConversations(actor, args)
        case 'cancel_run':
            return cancelAgentRun(actor, args)
        case 'rename_conversation':
            return renameConversationTool(actor, args)
        case 'archive_conversation':
            return archiveConversationTool(actor, args)
        case 'restore_conversation':
            return restoreConversationTool(actor, args)
        case 'delete_conversation':
            return deleteConversationTool(actor, args)
        case 'archive_conversations':
            return archiveConversationsTool(actor, args)
        case 'restore_conversations':
            return restoreConversationsTool(actor, args)
        case 'delete_conversations':
            return deleteConversationsTool(actor, args)
        case 'list_pending_cards':
        case 'answer_card':
            return dispatchInboxTool(actor, name, args, 'api')
        default:
            return await dispatchPublishTool(actor, name, args)
    }
}
