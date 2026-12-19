import { agentKindPolicy, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, parseHitlReply, reportBestEffortFailure, sleep } from '@rerun/contracts'
import { z } from 'zod'

import { assertAgentInWorkspace, assertRunInReach, coworkerRowIdsOf, runSessionsInReach, type Actor } from '@/app/api/_auth/access'
import { personRunIn, personRunParams } from '@/app/api/_auth/permissions'
import { refusedAsArchived, startChat } from '@/lib/chat/start-chat'
import { waitingCardIn } from '@/lib/foreman/inbox-tools'
import { sendForemanTurnAsMember } from '@/lib/foreman/member-turn'
import { conversationUrl, webhookOrigin } from '@/lib/webhooks/payload'
import { getRun as engineGetRun, getRunTools as engineGetRunTools, listRuns as engineListRuns } from '@/lib/engine/client'
import type { EngineConnection, EngineRunDetail } from '@/lib/engine/types'
import { mcpArg, parseArgs } from '@/lib/mcp/args'
import { memberBehindKey } from '@/lib/mcp/member'
import { projectOrigin, projectRun, projectStarter } from '@/lib/mcp/run-projection'
import { truncateField } from '@/lib/mcp/truncate'
import { turnRulesFor } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import { approverOnlyRefusal, refusedForApprover, startPastDepartedApprover } from '../approver.service'
import { ensureSessionRow, resolveAgentTarget } from '../chat.service'
import { recordSessionParticipant } from '../notification-audience.service'
import type { AccountToolHandler } from './context'
import { discardBody } from '@/lib/net/discard-body'

const RUN_POLL_INTERVAL_MS = 2000
const DEFAULT_WAIT_SECONDS = 120
// Under the shortest caller's give-up, the Chief of Staff's hub call at 180 s (Claude's connectors wait
// 240 s), with room for the last run read: waited any longer, the answer and its run id reach nobody,
// while the run carries on (RER-816).
const MAX_WAIT_SECONDS = 150

// A Claude or ChatGPT subscription runs its whole turn as one step: its steps, tokens and output
// land when the turn ends, while each tool call is written as it finishes (RER-1097).
const RUNNING_NOTE = 'Still running. On a Claude or ChatGPT subscription, steps, tokens and output are written when the turn ends: toolCallsSoFar and lastToolCallAt show its progress until then.'

const ARCHIVED_CONVERSATION = 'This conversation is archived: restore it with restore_conversation before sending to it, or start a new one without sessionId.'

// A card fills in only in the Rerun app, while the coworker's last message still points to "the card
// below": a caller outside the app saw no card, and the user went round in circles (RER-1170). The
// answer names the card, says who answers it and where. The app opens a chat tab by the conversation
// it knows (`sessions.id`), never by the engine's session id. `linkAgentId` is null for the Chief of
// Staff, whose conversations no link opens.
async function waitingOn(run: EngineRunDetail, actor: Actor, conversationId: string | null, linkAgentId: string | null) {
    if (run.status === 'running' || !conversationId) return {}
    const card = await waitingCardIn(conversationId, actor).catch((error: unknown) => {
        reportBestEffortFailure(error, 'send_message: read the waiting card', { workspaceId: actor.workspaceId })
        return null
    })
    if (!card) return {}
    const url = linkAgentId ? conversationUrl(await webhookOrigin(actor.workspaceId), linkAgentId, conversationId) : null
    const where = url ? `open ${url}` : `open their conversation with the ${FOREMAN_DISPLAY_NAME} in the Rerun app`
    const stopped = `The run stopped on a card (${card.kind})`
    const note =
        card.answeredBy === 'user'
            ? `${stopped} only the person completes in the Rerun app: it never shows here, whatever the message above says about a card. Tell them to ${where} and complete it there, then continue with send_message.`
            : linkAgentId
              ? `${stopped}: answer it with answer_card (sessionId "${conversationId}", toolCallId "${card.toolCallId}") once the person decided, or tell them to ${where}.`
              : `${stopped}: answer_card does not reach the ${FOREMAN_DISPLAY_NAME}'s conversations. Once the person decided, send their answer with send_message (agentId "${FOREMAN_AGENT_ID}", sessionId "${conversationId}"), or tell them to ${where}.`
    return { waitingOn: { ...card, url }, note }
}

async function waitForRun(conn: EngineConnection, engineAgentId: string, runId: string, waitSeconds: number): Promise<EngineRunDetail> {
    const deadline = Date.now() + waitSeconds * 1000
    let run = await engineGetRun(conn, engineAgentId, runId)
    while (run.status === 'running' && Date.now() < deadline) {
        await sleep(RUN_POLL_INTERVAL_MS)
        run = await engineGetRun(conn, engineAgentId, runId)
    }
    return run
}

// A conversation of the member who created the key, as their own chat would hold it: `sessionId` is
// the conversation as the app knows it, the id that continues it.
async function messageChiefOfStaff(actor: Actor, message: string, sessionId: string | undefined, waitSeconds: number) {
    const turn = await sendForemanTurnAsMember(memberBehindKey(actor), message, sessionId)
    const run = await waitForRun(turn.target.conn, turn.target.engineAgentId, turn.runId, waitSeconds)
    return {
        ...projectRun(run),
        sessionId: turn.conversationId,
        conversationId: turn.conversationId,
        output: run.output ?? null,
        ...(run.status === 'running' ? { note: `Still working after ${waitSeconds}s. The run continues: read it later with get_run and agentId "${FOREMAN_AGENT_ID}".` } : {}),
        ...(await waitingOn(run, actor, turn.conversationId, null)),
    }
}

// The engine session a key continues, read by its row: a machine that predates archiving would take it.
async function conversationArchivedOn(agentId: string, engineSessionId: string): Promise<boolean> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['archived_at'] as const, { agent_id: agentId, engine_session_id: engineSessionId })
    return !!data?.archived_at
}

const sendMessageArgs = z.object({
    agentId: mcpArg.required('agentId'),
    message: mcpArg.required('message'),
    sessionId: mcpArg.string(),
    waitSeconds: mcpArg.clamped(DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS),
})
const listRunsArgs = z.object({ agentId: mcpArg.required('agentId'), limit: mcpArg.clamped(20, 200) })
const getRunArgs = z.object({ agentId: mcpArg.required('agentId'), runId: mcpArg.required('runId'), includeToolCalls: mcpArg.boolean() })

export const runTools: Record<string, AccountToolHandler> = {
    send_message: async ({ actor, args, followerId }) => {
        const { agentId, message, sessionId: continued, waitSeconds } = parseArgs(sendMessageArgs, args)
        if (agentId === FOREMAN_AGENT_ID) return await messageChiefOfStaff(actor, message, continued, waitSeconds)

        const [{ conn, engineAgentId, access }, person, recipient, { privateSetup }] = await Promise.all([resolveAgentTarget(agentId, parseHitlReply(message) ? 'conversations.answer' : 'coworkers.use', actor), personRunParams(actor), assertAgentInWorkspace(agentId, 'use', actor), turnRulesFor(actor)])
        // Its conversations are each member's own: they go through the door that opens one of the member's.
        if (agentKindPolicy(recipient.kind).conversations === 'per-member') throw new Error(`Talk to the ${FOREMAN_DISPLAY_NAME} with agentId "${FOREMAN_AGENT_ID}".`)

        if (continued && (await conversationArchivedOn(agentId, continued))) throw new Error(ARCHIVED_CONVERSATION)
        const res = await startPastDepartedApprover(conn, engineAgentId, () => startChat(conn, engineAgentId, { message, sessionId: continued, source: 'api', ...personRunIn(person, access), ...(privateSetup ? { privateSetup } : {}) }, null))
        if (await refusedAsArchived(res)) throw new Error(ARCHIVED_CONVERSATION)
        const awaited = await refusedForApprover(res)
        if (awaited) {
            discardBody(res)
            throw new Error(`${(await approverOnlyRefusal(awaited, conn.workspaceId)).error} They answer the card with answer_card; nothing else goes into this conversation until then.`)
        }
        if (!res.ok) throw new Error(`The coworker could not be reached: ${res.status} ${await res.text().catch(() => '')}`.trim())

        const runId = res.headers.get('x-run-id')
        const sessionId = res.headers.get('x-session-id')
        // The engine buffers the run's stream on its side, so dropping the response here
        // reads as one subscriber leaving: the agent keeps working either way.
        discardBody(res)
        if (!runId) throw new Error('The engine accepted the message but did not return a run id.')
        // Same reason as the foreman's setup hand-over: /chat announces no session, so without
        // this the conversation never shows up in the agent's chat.
        const conversationId = sessionId ? await ensureSessionRow(agentId, sessionId, message, { source: 'api', status: 'working' }) : null
        if (conversationId) await recordSessionParticipant(conversationId, followerId)

        const run = await waitForRun(conn, engineAgentId, runId, waitSeconds)
        return {
            ...projectRun(run),
            sessionId: sessionId ?? run.sessionId,
            // The engine's id above continues the conversation through send_message; this one is
            // the conversation as the app knows it, the only id a show_agents or focus_agent row
            // can open. Handed the engine's, the chat would send to a conversation it cannot find.
            conversationId,
            output: run.output ?? null,
            ...(run.status === 'running' ? { note: `Still working after ${waitSeconds}s. The run continues — read it later with get_run.` } : {}),
            ...(await waitingOn(run, actor, conversationId, agentId)),
        }
    },

    list_runs: async ({ actor, args }) => {
        const { agentId, limit } = parseArgs(listRunsArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const runs = await engineListRuns(conn, engineAgentId, { limit })
        const [reach, rowIds] = await Promise.all([runSessionsInReach(agentId, runs.map(run => run.sessionId), actor), coworkerRowIdsOf(actor, runs.flatMap(run => (run.starterKind === 'coworker' && run.starterId ? [run.starterId] : [])))])
        const rowIdOf = (engineId: string) => rowIds.get(engineId) ?? null
        return { runs: runs.filter(run => reach.inReach(run.sessionId)).map(run => ({ ...projectRun(run), starter: projectStarter(run, rowIdOf) })) }
    },

    get_run: async ({ actor, args }) => {
        const { agentId, runId, includeToolCalls } = parseArgs(getRunArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const run = await engineGetRun(conn, engineAgentId, runId)
        assertRunInReach(await runSessionsInReach(agentId, [run.sessionId], actor), run)
        const [toolCalls, rowIds] = await Promise.all([
            includeToolCalls === true ? engineGetRunTools(conn, engineAgentId, runId) : null,
            coworkerRowIdsOf(actor, [run.starterKind === 'coworker' ? run.starterId : null, run.originAgentId].filter((id): id is string => !!id)),
        ])
        const rowIdOf = (engineId: string) => rowIds.get(engineId) ?? null

        return {
            ...projectRun(run),
            starter: projectStarter(run, rowIdOf),
            ...projectOrigin(run, rowIdOf),
            output: run.output ?? null,
            ...(run.status === 'running' && run.toolCallCount !== undefined ? { toolCallsSoFar: run.toolCallCount, lastToolCallAt: run.lastToolCallAt ?? null, note: RUNNING_NOTE } : {}),
            ...(toolCalls
                ? {
                      // A run's own tool results are unbounded, and a run that itself read
                      // runs nests them. Handed back whole they cost more context than the
                      // run they describe.
                      toolCalls: toolCalls.map(call => ({
                          step: call.stepNumber,
                          tool: call.toolName,
                          input: truncateField(call.inputJson),
                          result: truncateField(call.resultJson),
                          isError: call.isError === 1,
                          durationMs: call.durationMs,
                      })),
                  }
                : {}),
        }
    },
}
