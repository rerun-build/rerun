import { agentKindPolicy, appendAttachmentsRef, bestEffort, buildAttachmentsRef, CHAT_ATTACHMENTS_DIR, errorMessage, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, parseHitlReply, uniqueAttachmentName, type VoiceCall } from '@rerun/contracts'
import { nanoid } from 'nanoid'

import { assertAgentInWorkspace, type Actor } from '@/app/api/_auth/access'
import { personRunIn, personRunParams } from '@/app/api/_auth/permissions'
import { QUEUED_RETRY_DELAYS_MS, refusedAsArchived, startChat } from '@/lib/chat/start-chat'
import { agentFilesBase, deleteFile, writeFileText } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { discardBody } from '@/lib/net/discard-body'
import { turnRulesFor } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { approverOnlyRefusal, refusedForApprover, startPastDepartedApprover } from '../approver.service'
import { ensureSessionRow, resolveAgentTarget } from '../chat.service'
import { recordSessionParticipant } from '../notification-audience.service'

const ARCHIVED_CONVERSATION = 'This conversation is archived: restore it with restore_conversation before sending to it, or start a new one without sessionId.'

// The engine session a key continues, read by its row: a machine that predates archiving would take it.
async function conversationArchivedOn(agentId: string, engineSessionId: string): Promise<boolean> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['archived_at'] as const, { agent_id: agentId, engine_session_id: engineSessionId })
    return !!data?.archived_at
}

// `res` still holds the run's stream: a caller that does not read it lets it go with discardBody.
// `sessionId` is the engine's, the one that continues the conversation; `conversationId` the row the
// app opens it by.
export type CoworkerTurn = { conn: EngineConnection; engineAgentId: string; res: Response; runId: string; sessionId: string | null; conversationId: string | null }

// `title`: the name of the conversation it opens, when it should not be named after the message.
// `data`: JSON the coworker gets as a file attached to the message.
type TurnOptions = { call?: VoiceCall; title?: string; signal?: AbortSignal; data?: string }

function dropTurnData(conn: EngineConnection, engineAgentId: string, path: string): void {
    bestEffort(deleteFile(conn, agentFilesBase(engineAgentId), path), 'send_message: delete the data of a message not sent', { workspaceId: conn.workspaceId })
}

async function writeTurnData(conn: EngineConnection, engineAgentId: string, data: string): Promise<string> {
    const path = `${CHAT_ATTACHMENTS_DIR}/${uniqueAttachmentName('data.json', nanoid(6))}`
    try {
        await writeFileText(conn, agentFilesBase(engineAgentId), path, data)
    } catch (err) {
        // A write that timed out may have landed.
        dropTurnData(conn, engineAgentId, path)
        throw new Error(`The data could not be written to the coworker's files, so the message was not sent: ${errorMessage(err)}`)
    }
    return path
}

// The engine refuses a message before it starts a run. A proxy in front of it answers these when the
// connection broke, and the run may be on its way.
const mayHaveStarted = (res: Response) => res.ok || res.status === 502 || res.status === 504

// A message an API key sends to a coworker other than the Chief of Staff, as its member would send it.
// A caller writes again as soon as a run reads done, while the engine still holds the conversation until
// the run's CLI is down (up to 15 s): the message waits for it rather than failing (RER-1895).
export async function startCoworkerTurn(actor: Actor, agentId: string, message: string, continued: string | undefined, followerId: string | null, { call, title, signal, data }: TurnOptions = {}): Promise<CoworkerTurn> {
    const [{ conn, engineAgentId, access }, person, recipient, { privateSetup }] = await Promise.all([resolveAgentTarget(agentId, parseHitlReply(message) ? 'conversations.answer' : 'coworkers.use', actor), personRunParams(actor), assertAgentInWorkspace(agentId, 'use', actor), turnRulesFor(actor)])
    // Its conversations are each member's own: they go through the door that opens one of the member's.
    if (agentKindPolicy(recipient.kind).conversations === 'per-member') throw new Error(`Talk to the ${FOREMAN_DISPLAY_NAME} with agentId "${FOREMAN_AGENT_ID}".`)
    if (data !== undefined && parseHitlReply(message)) throw new Error('This message answers a card, which takes no data: send the answer alone, then the data with your next message. The message was not sent.')

    if (continued && (await conversationArchivedOn(agentId, continued))) throw new Error(ARCHIVED_CONVERSATION)
    const dataPath = data === undefined ? null : await writeTurnData(conn, engineAgentId, data)
    const sent = dataPath ? appendAttachmentsRef(message, buildAttachmentsRef([dataPath])) : message
    const res = await startPastDepartedApprover(conn, engineAgentId, () => startChat(conn, engineAgentId, { message: sent, sessionId: continued, source: 'api', ...(call && { call }), ...personRunIn(person, access), ...(privateSetup ? { privateSetup } : {}) }, QUEUED_RETRY_DELAYS_MS, { signal }))
    if (dataPath && !mayHaveStarted(res)) dropTurnData(conn, engineAgentId, dataPath)
    if (await refusedAsArchived(res)) throw new Error(ARCHIVED_CONVERSATION)
    const awaited = await refusedForApprover(res)
    if (awaited) {
        discardBody(res)
        throw new Error(`${(await approverOnlyRefusal(awaited, conn.workspaceId)).error} They answer the card with answer_card; nothing else goes into this conversation until then.`)
    }
    if (res.status === 409) {
        const busy = (await res.json().catch(() => null)) as { runId?: string } | null
        throw new Error(`The coworker is still working in this conversation${busy?.runId ? ` (run ${busy.runId})` : ''}. Wait for that run with get_run, then send the message again, or start a new conversation without sessionId.`)
    }
    if (!res.ok) throw new Error(`The coworker could not be reached: ${res.status} ${await res.text().catch(() => '')}`.trim())

    const runId = res.headers.get('x-run-id')
    const sessionId = res.headers.get('x-session-id')
    if (!runId) {
        discardBody(res)
        throw new Error('The engine accepted the message but did not return a run id.')
    }
    // Same reason as the foreman's setup hand-over: /chat announces no session, so without
    // this the conversation never shows up in the agent's chat.
    const conversationId = sessionId ? await ensureSessionRow(agentId, sessionId, title ?? message, { source: 'api', status: 'working' }) : null
    if (conversationId) await recordSessionParticipant(conversationId, followerId)
    return { conn, engineAgentId, res, runId, sessionId, conversationId }
}
