import 'server-only'

import { FOREMAN_AGENT_ID, buildThreadNoteMessage, isCallPickUp, type VoiceCall } from '@rerun/contracts'

import { actorFromContext, type UserActor } from '@/app/api/_auth/access'
import { resolveAgentTarget, type AgentChatTarget } from '@/app/api/_services/chat.service'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { sendTurn } from '@/lib/chat/send-turn'
import { noteRefusal } from '@/lib/chat/thread-note'
import { randomUuid } from '@/lib/random-uuid'
import { embedAhead } from '@/lib/services/embed'
import { memberContext } from './checkin-context'
import { copyToShippedForemanRow, engineSessionOf, startEngineConversation } from './conversation'
import { foremanTurnParams } from './engine-turn'
import { workspaceHasChiefOfStaff } from './availability.server'
import { loadForemanState } from './state'
import { resolveForemanSurface } from './surface.server'
import { discardBody } from '@/lib/net/discard-body'

export type MemberForemanTurn = { target: AgentChatTarget; runId: string; conversationId: string }

// A message to the Chief of Staff from outside the app, in the name of one member: the turn their
// chat would send, in a conversation of their own (a new thread, or one of theirs to continue).
// Nothing streams back: the caller reads the run once it ends.
export async function sendForemanTurnAsMember(actor: UserActor, message: string, conversationId?: string, options: { noteFrom?: string } = {}): Promise<MemberForemanTurn> {
    const { res, ...turn } = await startForemanTurnAsMember(actor, message, conversationId, options)
    // The engine buffers the run on its side: leaving the stream reads as one reader leaving.
    discardBody(res)
    return turn
}

// The same turn with its stream still open in `res`. It waits for a turn that is ending, or that a voice
// call cut off, to let go of the conversation rather than failing on it (RER-1895).
// `noteFrom`: the Chief of Staff posts this message itself, from that other conversation.
export async function startForemanTurnAsMember(actor: UserActor, message: string, conversationId?: string, { call, signal, noteFrom }: { call?: VoiceCall; signal?: AbortSignal; noteFrom?: string } = {}): Promise<MemberForemanTurn & { res: Response }> {
    if (!(await workspaceHasChiefOfStaff(actor.workspaceId))) throw new Error('This workspace has no Chief of Staff: talk to one of its coworkers instead.')
    const ctx = await memberContext(actor.workspaceId, actor.userId)
    if (!ctx || ctx.authUser.is_anonymous) throw new Error('The member who created this key is no longer in the workspace.')

    const existing = conversationId ? await engineSessionOf(ctx, conversationId) : null
    if (conversationId && !existing) throw new Error(`No conversation ${conversationId} of yours with the Chief of Staff. list_conversations with agentId "${FOREMAN_AGENT_ID}" gives them.`)
    if (existing?.archived) throw new Error(`The conversation ${conversationId} is archived: restore it with restore_conversation first, or send without conversationId to start a new one.`)

    const state = await loadForemanState(ctx, null)
    if (!existing && (await resolveForemanSurface(ctx.workspace.id, state, { canClaim: true })) !== 'engine') throw new Error('The Chief of Staff of this workspace is not available yet: finish the onboarding in the Rerun app first.')

    embedAhead(ctx.workspace.id, message)
    const target = await resolveAgentTarget(FOREMAN_AGENT_ID, 'chiefOfStaff.use', actorFromContext(ctx))
    const sessionId = conversationId ?? randomUuid()

    const res = await sendTurn({
        target,
        text: noteFrom ? buildThreadNoteMessage({ fromSessionId: noteFrom, text: message }) : message,
        threadNote: !!noteFrom,
        sender: ctx,
        author: await messageAuthorOf(ctx),
        queued: true,
        signal,
        engine: () => foremanTurnParams(ctx, state, target, { source: noteFrom ? 'dashboard' : 'api', typed: !noteFrom, call }),
        conversationId: sessionId,
        engineSessionId: existing?.engineSessionId ?? undefined,
        log: `agent=foreman source=${noteFrom ? 'thread_note' : 'api'}`,
        // The pick-up is nobody's message: the line under the conversation waits for the greeting.
        preview: noteFrom || isCallPickUp(message) ? null : message,
        // Tailing the run in flight, as the browser's chat does, would hand back that run's answer
        // as the answer to this message, and drop this one.
        answerBusy: async busy => Response.json({ error: 'run_in_flight', runId: busy?.runId ?? null }, { status: 409 }),
        open: async engineSessionId => {
            await startEngineConversation(ctx, sessionId, engineSessionId, message, 'thread', 'api')
            return sessionId
        },
        recorded: copyToShippedForemanRow,
    })

    if (!res.ok) {
        if (noteFrom) throw await noteRefusal(res)
        const body = (await res.json().catch(() => null)) as { error?: string; runId?: string | null } | null
        if (body?.error === 'run_in_flight') throw new Error(`The Chief of Staff is still answering in this conversation${body.runId ? ` (run ${body.runId})` : ''}. Wait for that run with get_run and agentId "${FOREMAN_AGENT_ID}", then send the message again, or start a new conversation without sessionId.`)
        throw new Error(body?.error ?? `The Chief of Staff could not be reached (${res.status}).`)
    }
    const runId = res.headers.get('x-run-id')
    if (!runId) {
        discardBody(res)
        throw new Error('The engine accepted the message but did not return a run id.')
    }
    return { target, res, runId, conversationId: res.headers.get('x-session-id') ?? sessionId }
}
