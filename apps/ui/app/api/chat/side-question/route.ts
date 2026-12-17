import { FOREMAN_AGENT_ID, hubSideQuestionRequestSchema, SIDE_QUESTION_ERRORS } from '@rerun/contracts'

import { actorFromContext } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { getExistingSession, resolveAgentTarget } from '@/app/api/_services/chat.service'
import { isConversationId } from '@/lib/chat/conversation-id'
import { agentTargetRefusal, COWORKER_UNAVAILABLE } from '@/lib/chat/agent-target-refusal'
import { answerOnTheSide, sideQuestionError } from '@/lib/chat/side-question.server'
import { turnRulesFor } from '@/lib/workspace/features.server'

// A quick question to a coworker beside its conversation (`/btw`): answered at once, while its run
// goes on, and kept out of the conversation.
export async function POST(request: Request) {
    let actor: ReturnType<typeof actorFromContext>
    try {
        actor = actorFromContext(await requireWorkspaceContext())
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const parsed = hubSideQuestionRequestSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'Invalid request body' }, { status: 400 })
    const { agentId, sessionId, question, connectionId, model } = parsed.data

    let target: Awaited<ReturnType<typeof resolveAgentTarget>>
    try {
        target = await resolveAgentTarget(agentId, 'coworkers.use', actor)
    } catch (err) {
        return agentTargetRefusal(err)
    }
    if (target.engineAgentId === FOREMAN_AGENT_ID) return Response.json({ error: COWORKER_UNAVAILABLE }, { status: 400 })

    let engineSessionId: string | undefined
    if (sessionId) {
        if (!isConversationId(sessionId)) return sideQuestionError(SIDE_QUESTION_ERRORS.sessionNotFound, 404)
        try {
            const existing = await getExistingSession(sessionId, actor)
            if (existing.agentId !== agentId) return sideQuestionError(SIDE_QUESTION_ERRORS.sessionNotFound, 404)
            engineSessionId = existing.engineSessionId ?? undefined
        } catch (err) {
            // Missing, in another workspace or in a Box out of reach: all the same to the caller.
            if (err instanceof AuthorizationError) return sideQuestionError(SIDE_QUESTION_ERRORS.sessionNotFound, 404)
            return sideQuestionError(SIDE_QUESTION_ERRORS.failed, 500)
        }
    }

    const { modelChoice } = await turnRulesFor(actor)
    return answerOnTheSide(target, { engineSessionId, question, ...(modelChoice ? { connectionId, model } : {}) }, `agent=${agentId}`)
}
