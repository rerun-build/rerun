import { actorFromContext, assertAgentAccess, can, spaceAccessMap, type Actor, type BoxAccess } from '@/app/api/_auth/access'
import { AuthorizationError, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { heldApprover } from '@/app/api/_services/approver.service'
import { findIdleSessions, resolveAgentTarget } from '@/app/api/_services/chat.service'
import { NOT_ARCHIVED, ownerFilterOf } from '@/app/api/_services/session-history.service'
import { fetchLiveSessions, liveStatusOf, sweepZombieSessions } from '@/lib/board/live-sessions'
import { agentFromRow, computeAgentStatus } from '@/lib/board/types'
import { getAgent as engineGetAgent } from '@/lib/engine/client'
import { errorMessageOf } from '@/lib/notifications/attention-details'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import type { Database } from '@/app/api/database.types'
import type { AgentView, BoardAgent, CoworkerLook } from '@rerun/contracts'
import { sitsInABox } from '@/lib/agents/in-box'

const AGENT_COLUMNS = ['id', 'name', 'handle', 'description', 'template_id', 'col', 'row', 'workspace_id', 'space_id', 'disabled_at', 'disabled_reason', 'look'] as const

function boardAgentFromRow(row: Parameters<typeof agentFromRow>[0]): BoardAgent {
    const { position: _position, ...agent } = agentFromRow(row)
    return agent
}

// The caller's level on each Box of the workspace. A role that manages every Box needs no read.
async function boxAccessOfSpace(actor: Actor): Promise<(spaceId: string) => BoxAccess> {
    if (can(actor, 'boxes.manageAll')) return () => 'manage'
    const map = await spaceAccessMap(actor)
    return spaceId => map.get(spaceId) ?? 'none'
}

// The server side of the board's hydrate: every agent the caller reaches, in the Boxes it sees, with
// the status its live sessions give it and the caller's level on its Box. Reachability is not in
// here, it comes from the health poll, so a Box that does not answer never holds up the list.
export async function listBoardAgents(ctx: WorkspaceContext): Promise<BoardAgent[]> {
    const actor = actorFromContext(ctx)
    const [{ data, error }, accessOf] = await Promise.all([selectMany(ctx.supabase, 'agents', AGENT_COLUMNS, { workspace_id: ctx.workspace.id, kind: 'coworker' }, { column: 'created_at' }), boxAccessOfSpace(actor)])
    if (error) throw error
    const agents = (data ?? []).filter(sitsInABox).flatMap(row => {
        const access = accessOf(row.space_id)
        return access === 'none' ? [] : [{ ...boardAgentFromRow(row), access }]
    })
    if (agents.length === 0) return []

    const sessions = (await fetchLiveSessions(ctx.supabase, agents.map(a => a.id))) ?? []
    await sweepZombieSessions(ctx.supabase, sessions, sessionIds => findIdleSessions(sessionIds, actor))

    return agents.map(agent => ({ ...agent, status: computeAgentStatus(sessions.filter(s => s.agentId === agent.id), true) }))
}

export async function readAgentView(ctx: WorkspaceContext, agentId: string): Promise<AgentView> {
    const actor = actorFromContext(ctx)
    const [{ data: row, error }, { access, agent: accessed, actor: caller }, statusOf] = await Promise.all([selectMaybeSingle(ctx.supabase, 'agents', AGENT_COLUMNS, { id: agentId }), assertAgentAccess(agentId, 'use', actor), liveStatusOf(ctx.supabase, [agentId])])
    if (error) throw error
    if (!row || !sitsInABox(row) || row.workspace_id !== ctx.workspace.id || access === 'none') throw new AuthorizationError('coworkerNotFound')

    const agent: BoardAgent = { ...boardAgentFromRow(row), status: statusOf(row.id), access }
    if (agent.disabledAt) return { agent, detail: null, locked: false, lastError: null }

    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
    const [detail, lastError] = await Promise.all([engineGetAgent(conn, engineAgentId), readLastError(ctx, accessed.id, ownerFilterOf(accessed, caller))])
    // An approver who left, or no longer reaches the Box, answers nothing: the app reads the cards they
    // held as everyone's, which the engine makes them once the setting is cleared. A failed check keeps the
    // setting as it is: the engine still guards the card.
    const approver = await heldApprover(conn, engineAgentId, detail.config.approver).catch(() => detail.config.approver)
    return { agent, detail: approver === detail.config.approver ? detail : { ...detail, config: { ...detail.config, approver } }, locked: false, lastError }
}

// The look a coworker wears as it is saved, sticker and free colour included: what a phone's editor
// starts from, so that saving never writes back the look adapted to an older build.
export async function readSavedAgentLook(ctx: WorkspaceContext, agentId: string): Promise<CoworkerLook | null> {
    return boardAgentFromRow(await usableCoworkerRow(ctx, agentId)).look ?? null
}

// « Clear the error » of a coworker, as the web's menu does: only its conversations in error go back to
// rest, one that waits on someone stays (RER-1328).
export async function clearCoworkerErrors(ctx: WorkspaceContext, agentId: string): Promise<void> {
    await usableCoworkerRow(ctx, agentId)
    const { error } = await createServiceRoleClient().from('sessions').update<Database['public']['Tables']['sessions']['Update']>({ status: 'idle' }).eq('agent_id', agentId).eq('status', 'error')
    if (error) throw error
}

// The coworker a caller may use in its workspace, or a 404 for one it does not reach.
export async function usableCoworkerRow(ctx: WorkspaceContext, agentId: string) {
    const [{ data: row, error }, { access }] = await Promise.all([selectMaybeSingle(ctx.supabase, 'agents', AGENT_COLUMNS, { id: agentId }), assertAgentAccess(agentId, 'use', actorFromContext(ctx))])
    if (error) throw error
    if (!row || !sitsInABox(row) || row.workspace_id !== ctx.workspace.id || access === 'none') throw new AuthorizationError('coworkerNotFound')
    return row
}

// Why the coworker shows in error: its latest conversation in error the caller reads, and the error of the run that
// put it there. The session row keeps no cause, the notification of the failed run does.
async function readLastError(ctx: WorkspaceContext, agentId: string, owner: ReturnType<typeof ownerFilterOf>): Promise<AgentView['lastError']> {
    if (!owner) return null
    const { data: sessions, error } = await selectMany(ctx.supabase, 'sessions', ['id', 'engine_session_id'] as const, { agent_id: agentId, ...owner.filter, status: 'error', ...NOT_ARCHIVED }, { column: 'updated_at', ascending: false }, 1)
    if (error) throw error
    const session = sessions?.[0]
    if (!session?.engine_session_id) return null

    const { data: notifications, error: notificationError } = await selectMany(ctx.supabase, 'notifications', ['message', 'metadata'] as const, { agent_id: agentId, engine_session_id: session.engine_session_id, kind: 'error' }, { column: 'created_at', ascending: false }, 1)
    if (notificationError) throw notificationError
    const notification = notifications?.[0]
    const message = notification ? errorMessageOf(notification).trim() : ''
    return message ? { message, conversationId: session.id } : null
}
