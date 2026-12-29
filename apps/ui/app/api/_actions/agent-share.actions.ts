'use server'

import { AGENT_SHARE_MAX_COWORKERS, teamShareLinkRequestSchema, type AgentShareLink, type AgentSharePlan, type SharedCoworkers } from '@rerun/contracts'
import { z } from 'zod'
import { getAdminEmail } from '@/lib/auth/admin'
import { actorFromContext } from '@/app/api/_auth/access'
import { assertPermissionInSpace } from '@/app/api/_auth/permissions'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { assertCanManageShare, manageableShares, shareManageableAgentIds } from '@/lib/agents/share-access'
import { createCoworkerCopyLink, planCoworkerCopies, planCoworkerCopy } from '@/app/api/_services/agent-share.service'
import { installAgentShare, type AgentShareInstallOutcome } from '@/lib/agents/share-install'
import { readBoardAgents } from '@/app/api/_services/agent.service'
import type { IsoAgent } from '@/lib/board/types'
import { listWorkspaceShares, readAgentShare, revokeAgentShare, type WorkspaceShare } from '@/lib/agents/share-read'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { AppError, failureOf, type ActionFailure } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'

// A share is a transfer to one person behind an unguessable, revocable token, not a page anyone
// installs from. What keeps it safe is the freeze (the snapshot cannot grow after it is sent), the redaction (the engine
// strips every credential on the way out) and revocation (the object is deleted, not flagged).

type ActionResult<T = unknown> = ({ ok: true } & T) | ActionFailure

export async function planAgentShareAction(agentId: string): Promise<ActionResult<{ plan: AgentSharePlan }>> {
    try {
        await requireFeatureContext('shareLinks')
        const id = z.string().uuid().parse(agentId)
        return { ok: true, plan: await planCoworkerCopy(await requireWorkspaceContext(), id) }
    } catch (err) {
        return failureOf(err, 'inspectCoworkerFailed')
    }
}

// In one call: Next runs the actions of a page one after the other, and a team would wait for each plan.
export async function planAgentSharesAction(agentIds: string[]): Promise<ActionResult<{ plans: AgentSharePlan[] }>> {
    try {
        await requireFeatureContext('shareLinks')
        const ids = z.array(z.uuid()).min(1).max(AGENT_SHARE_MAX_COWORKERS).parse(agentIds)
        return { ok: true, plans: await planCoworkerCopies(await requireWorkspaceContext(), ids) }
    } catch (err) {
        return failureOf(err, 'inspectCoworkerFailed')
    }
}

export async function createAgentShareAction(input: unknown): Promise<ActionResult<AgentShareLink>> {
    try {
        await requireFeatureContext('shareLinks')
        const { agentIds, include } = teamShareLinkRequestSchema.parse(input)
        return { ok: true, ...(await createCoworkerCopyLink(await requireWorkspaceContext(), agentIds, include)) }
    } catch (err) {
        return failureOf(err, 'createShareLinkFailed')
    }
}

export async function listAgentSharesAction(): Promise<ActionResult<{ shares: WorkspaceShare[] }>> {
    try {
        await requireFeatureContext('shareLinks')
        const ctx = await requireWorkspaceContext()
        const [shares, manageable] = await Promise.all([listWorkspaceShares(ctx.supabase, ctx.workspace.id), shareManageableAgentIds(actorFromContext(ctx))])
        return { ok: true, shares: manageableShares(shares, manageable) }
    } catch (err) {
        return failureOf(err, 'readShareLinksFailed')
    }
}

export async function revokeAgentShareAction(shareId: string): Promise<ActionResult<object>> {
    try {
        await requireFeatureContext('shareLinks')
        const id = z.string().uuid().parse(shareId)
        const ctx = await requireWorkspaceContext()
        await assertCanManageShare(ctx.supabase, id, actorFromContext(ctx))
        await revokeAgentShare(ctx.supabase, id, ctx.workspace.id)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'revokeLinkFailed')
    }
}

// No session at all: the token is the capability, and this is what a visitor without an account
// reads before deciding to sign up. A revoked, swept or never-real token answers the same `null`,
// so the link cannot be used to confirm that something once existed here.
export async function getSharedAgentAction(token: string): Promise<SharedCoworkers | null> {
    const parsed = z.string().trim().max(64).safeParse(token)
    if (!parsed.success) return null
    return readAgentShare(createServiceRoleClient(), parsed.data)
}

const installInputSchema = z.object({
    token: z.string().min(1).max(64),
    spaceId: z.string().uuid(),
    position: z.object({ col: z.number().int(), row: z.number().int() }).optional(),
})

export type InstallSharedAgentResult = ({ ok: true; agents: IsoAgent[] } & AgentShareInstallOutcome) | ActionFailure

// The target space comes from the client but its workspace never does: assertSpaceAccess resolves
// it from the session, so an id from somewhere else resolves to "Box not found".
//
// The plan gate is re-checked here for the same reason it is on a template install: this action
// lands paid compute from a link anyone can hold, so UI-only gating would mean calling the action
// by hand is enough to skip it.
export async function installSharedAgentAction(input: unknown): Promise<InstallSharedAgentResult> {
    try {
        await requireFeatureContext('createCoworkers')
        const { token, spaceId, position } = installInputSchema.parse(input)
        const { actor } = await assertPermissionInSpace(spaceId, 'coworkers.create')
        const workspace_id = actor.workspaceId
        const supabase = createServiceRoleClient()

        if ((await getAdminEmail()) === null) {
            const { data: workspace } = await selectMaybeSingle(supabase, 'workspaces', ['subscription_status', 'organization_id'] as const, { id: workspace_id })
            const status = workspace?.subscription_status
            if (status !== 'active' && status !== 'trialing') throw new AppError(isManagedWorkspace(workspace) ? 'managedWorkspacePaused' : 'noActivePlan')
        }

        const outcome = await installAgentShare(supabase, token, { workspaceId: workspace_id, spaceId, actor, position })
        return { ok: true, ...outcome, agents: await readBoardAgents(outcome.agentIds) }
    } catch (err) {
        return failureOf(err, 'addSharedCoworkerFailed')
    }
}
