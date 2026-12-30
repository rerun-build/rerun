import 'server-only'

import { FOREMAN_AGENT_ID, type HealthDataView, type HealthSharingAnswer, type SendHealthDays, type SetHealthSharing } from '@rerun/contracts'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { agentIdMaps } from '@/app/api/_services/agent-id-maps'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { ApiError } from '@/lib/api-error'
import { forgetHealthData, readHealthSharing, sendHealthDays, setHealthSharing, supportsHealthData } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { refusal } from '@/lib/i18n/action-error'

// What a person's phone shares of their health is kept on the machine of the workspace, never here. Always
// the person signed in: the team of an organization signs as one author, so it shares nothing.

const UNAVAILABLE: HealthDataView = { available: false, sharing: null }

async function healthEngine(ctx: WorkspaceContext): Promise<EngineConnection | null> {
    if (ctx.organizationStaff) return null
    const engine = await findWorkspaceEngine(ctx.workspace.id)
    return engine && (await supportsHealthData(engine.conn)) ? engine.conn : null
}

async function requireHealthEngine(ctx: WorkspaceContext): Promise<EngineConnection> {
    const conn = await healthEngine(ctx)
    if (!conn) throw new ApiError(409, refusal('healthDataUnavailable'))
    return conn
}

function renamed(agentIds: string[], ids: Map<string, string>): string[] {
    return agentIds.flatMap(id => (id === FOREMAN_AGENT_ID ? [id] : (ids.get(id) ?? [])))
}

async function viewOf(workspaceId: number, { sharing }: HealthSharingAnswer): Promise<HealthDataView> {
    if (!sharing?.access.agentIds.length) return { available: true, sharing }
    const { toHub } = await agentIdMaps(workspaceId)
    return { available: true, sharing: { ...sharing, access: { ...sharing.access, agentIds: renamed(sharing.access.agentIds, toHub) } } }
}

export async function readHealthDataView(ctx: WorkspaceContext): Promise<HealthDataView> {
    const conn = await healthEngine(ctx)
    return conn ? viewOf(ctx.workspace.id, await readHealthSharing(conn, ctx.userId)) : UNAVAILABLE
}

export async function shareHealthData(ctx: WorkspaceContext, sharing: SetHealthSharing): Promise<HealthDataView> {
    const conn = await requireHealthEngine(ctx)
    const [{ toEngine }, person] = await Promise.all([agentIdMaps(ctx.workspace.id), messageAuthorOf(ctx)])
    const access = { ...sharing.access, agentIds: renamed(sharing.access.agentIds, toEngine) }
    return viewOf(ctx.workspace.id, await setHealthSharing(conn, ctx.userId, { ...sharing, access, personName: person.name ?? ctx.userEmail ?? ctx.userId }))
}

export async function receiveHealthDays(ctx: WorkspaceContext, sent: SendHealthDays): Promise<HealthDataView> {
    const conn = await requireHealthEngine(ctx)
    return viewOf(ctx.workspace.id, await sendHealthDays(conn, ctx.userId, sent))
}

export async function stopSharingHealthData(ctx: WorkspaceContext): Promise<HealthDataView> {
    const conn = await requireHealthEngine(ctx)
    return viewOf(ctx.workspace.id, await forgetHealthData(conn, ctx.userId))
}

// A person who leaves the workspace, or deletes their account, takes their health data with them. A
// machine that does not answer keeps it until its 30 days are over.
export async function forgetMemberHealthData(workspaceId: number, userId: string): Promise<void> {
    try {
        const engine = await findWorkspaceEngine(workspaceId)
        if (engine && (await supportsHealthData(engine.conn))) await forgetHealthData(engine.conn, userId)
    } catch (err) {
        console.warn('[health-data] data of a departed member left until it expires', err)
    }
}
