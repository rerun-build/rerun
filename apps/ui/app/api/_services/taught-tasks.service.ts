import { FOREMAN_AGENT_ID, type CardPlace } from '@rerun/contracts'

import { actorFromContext } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { ensureSessionRow, getExistingSession, sessionRowOf } from '@/app/api/_services/chat.service'
import { DesktopUnavailableError } from '@/app/api/_services/desktop.service'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { isConversationId } from '@/lib/chat/conversation-id'
import type { EngineConnection } from '@/lib/engine/types'
import { engineSessionOf, findForemanThreadId, openForemanRoutineThread } from '@/lib/foreman/conversation'
import { requireFeatureContext } from '@/lib/workspace/features.server'

// Whoever may drive a coworker's screen may show it a task there, and run the ones it was shown.
export type TaughtTasksTarget = { ctx: WorkspaceContext; conn: EngineConnection; agentId: string; engineAgentId: string }

export async function resolveTaughtTasks(agentId: string): Promise<TaughtTasksTarget> {
    const ctx = await requireFeatureContext('computer')
    if (ctx.authUser.is_anonymous) throw new DesktopUnavailableError('desktopNeedsAccount')
    const [{ agent }, conn] = await Promise.all([assertPermissionOnAgent(agentId, 'computers.use'), getWorkspaceConnection(ctx.workspace.id)])
    if (!agent.engine_agent_id) throw new DesktopUnavailableError('coworkerNotOnMachine')
    return { ctx, conn, agentId: agent.id, engineAgentId: agent.engine_agent_id }
}

const isForeman = ({ engineAgentId }: TaughtTasksTarget): boolean => engineAgentId === FOREMAN_AGENT_ID

// A conversation the page made an id for before its first message has nothing on the machine yet, and one
// that is not the caller's to read is never written in: the card then opens its own.
async function engineSessionIn(target: TaughtTasksTarget, sessionId: string | undefined): Promise<string | undefined> {
    if (!sessionId || !isConversationId(sessionId)) return undefined
    if (isForeman(target)) {
        const own = await engineSessionOf(target.ctx, sessionId)
        return own && !own.archived ? (own.engineSessionId ?? undefined) : undefined
    }
    try {
        const session = await getExistingSession(sessionId, actorFromContext(target.ctx))
        return session.agentId === target.agentId && !session.archived ? (session.engineSessionId ?? undefined) : undefined
    } catch (err) {
        if (err instanceof AuthorizationError) return undefined
        throw err
    }
}

export async function cardPlaceIn(target: TaughtTasksTarget, sessionId: string | undefined, message: string): Promise<CardPlace> {
    const [engineSessionId, author] = await Promise.all([engineSessionIn(target, sessionId), messageAuthorOf(target.ctx)])
    return { ...(engineSessionId ? { sessionId: engineSessionId } : {}), message, author }
}

// The conversation a run is written in, as the app names it. The machine announces one it opens before it
// answers; an announcement that got lost is made up for here.
export async function conversationOfRun(target: TaughtTasksTarget, engineSessionId: string, title: string): Promise<string | null> {
    if (isForeman(target)) {
        const known = await findForemanThreadId(target.ctx, engineSessionId)
        return known ?? (await openForemanRoutineThread(target.ctx.workspace.id, engineSessionId, title, { userId: target.ctx.userId, status: 'idle' }, 'dashboard'))?.id ?? null
    }
    return (await sessionRowOf(target.agentId, engineSessionId)) ?? ensureSessionRow(target.agentId, engineSessionId, title)
}
