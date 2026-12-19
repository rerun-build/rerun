import 'server-only'

import { approvalApproverId, approverSchema, APPROVER_ONLY, isRecord, type Approver } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'

import { membersReachingBox } from '@/app/api/_auth/box-reach'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import type { Database } from '@/app/api/database.types'
import { resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { patchAgent } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { refusal, type ActionRefusal } from '@/lib/i18n/action-error'
import { discardBody } from '@/lib/net/discard-body'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// Whether a member reaches the coworker's Box, the only members its approvals may be addressed to.
async function reachesCoworker(supabase: SupabaseClient<Database>, agent: { workspace_id: number; space_id: string | null }, userId: string): Promise<boolean> {
    const { data: memberships, error } = await selectWorkspaceMembers(supabase, ['user_id', 'role', 'box_scope'] as const, { workspace_id: agent.workspace_id, user_id: userId })
    // Thrown: read as "gone", a failed read would take the approver off the coworker.
    if (error) throw new Error(`Failed to read the membership of approver ${userId}: ${error.message}`)
    return (await membersReachingBox(supabase, agent.workspace_id, agent.space_id, memberships ?? [])).length > 0
}

// The approver an engine refused a message for (403 `approver_only`), null for any other answer.
export async function refusedForApprover(response: Response): Promise<Approver | null> {
    if (response.status !== 403) return null
    const body: unknown = await response.clone().json().catch(() => null)
    if (!isRecord(body) || body.code !== APPROVER_ONLY) return null
    const approver = approverSchema.safeParse(body.approver)
    return approver.success ? approver.data : null
}

// An approver who left the workspace, or no longer reaches the coworker's Box, answers nothing any
// more: the coworker loses them, which frees the cards they were sent. True when that happened, and
// the message is worth sending again.
export async function releaseDepartedApprover(conn: EngineConnection, engineAgentId: string, approver: Approver): Promise<boolean> {
    if (!conn.workspaceId) return false
    const supabase = createServiceRoleClient()
    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['workspace_id', 'space_id'] as const, { workspace_id: conn.workspaceId, engine_agent_id: engineAgentId })
    if (!agent || (await reachesCoworker(supabase, agent, approver.id))) return false
    await patchAgent(conn, engineAgentId, { approver: null })
    return true
}

// The approver the coworker still has, freed first when they no longer answer anything.
export async function heldApprover(conn: EngineConnection, engineAgentId: string, approver: Approver | null): Promise<Approver | null> {
    return approver && !(await releaseDepartedApprover(conn, engineAgentId, approver)) ? approver : null
}

// One message to the engine, sent again once when it waited on an approver who left: freed, their
// card goes back to whoever is in the chat. Whatever the engine answers then is the caller's to read.
export async function startPastDepartedApprover(conn: EngineConnection, engineAgentId: string, send: () => Promise<Response>): Promise<Response> {
    const first = await send()
    const approver = await refusedForApprover(first)
    if (!approver || !(await releaseDepartedApprover(conn, engineAgentId, approver))) return first
    discardBody(first)
    return send()
}

// The refusal a member reads, under the approver's name as the workspace knows it now: the brand for
// the team of the organization that runs it. Without the workspace, the name the coworker was given.
export async function approverOnlyRefusal(approver: Approver, workspaceId: number | undefined): Promise<ActionRefusal> {
    const identity = workspaceId ? (await resolveWorkspaceIdentities(createServiceRoleClient(), workspaceId, [approver.id])).get(approver.id) : null
    return refusal('approverOnly', { name: identity?.name ?? approver.name })
}

// The conversations of `agentIds` (among `sessionIds`) that wait on an approval addressed to someone
// other than `userId`: putting them aside would take them out of that member's « Needs you ».
export async function approvalsAddressedToOthers(supabase: SupabaseClient<Database>, agentIds: string[], sessionIds: string[] | 'all', userId: string): Promise<string[]> {
    if (agentIds.length === 0) return []
    const { data: sessions, error: sessionsError } = await selectMany(supabase, 'sessions', ['id', 'agent_id', 'engine_session_id'] as const, { agent_id: agentIds, status: 'awaiting_approval', ...(sessionIds === 'all' ? {} : { id: sessionIds }) })
    // Thrown: an empty answer would set aside the cards that wait on other members.
    if (sessionsError) throw new Error(`Failed to read the conversations waiting on an approval: ${sessionsError.message}`)
    const waiting = (sessions ?? []).filter(session => session.engine_session_id)
    if (waiting.length === 0) return []
    const { data, error } = await selectMany(supabase, 'notifications', ['agent_id', 'engine_session_id', 'metadata'] as const, { kind: 'approval', agent_id: [...new Set(waiting.map(session => session.agent_id))], engine_session_id: waiting.map(session => session.engine_session_id!) }, { column: 'created_at', ascending: false })
    if (error) throw new Error(`Failed to read the approval cards: ${error.message}`)
    const latest = new Map<string, unknown>()
    for (const row of data ?? []) {
        const key = `${row.agent_id}:${row.engine_session_id}`
        if (!latest.has(key)) latest.set(key, row.metadata)
    }
    const addressedElsewhere = (metadata: unknown) => {
        const input = isRecord(metadata) ? metadata.input : null
        const approverId = isRecord(input) ? approvalApproverId(input) : null
        return approverId !== null && approverId !== userId
    }
    return waiting.filter(session => addressedElsewhere(latest.get(`${session.agent_id}:${session.engine_session_id}`))).map(session => session.id)
}
