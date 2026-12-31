'use server'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { actorFromContext } from '@/app/api/_auth/access'
import { earliestAdminFirst, requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import { heldApprover } from '@/app/api/_services/approver.service'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { listMentionMembers } from '@/app/api/_services/mention.service'
import type { ApproverMember } from '@/components/agent/ApproverSetting'
import { getAgent as engineGetAgent, supportsApprover } from '@/lib/engine/client'
import { PROFILE_NAME_MAX } from '@/lib/auth/user-profile'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'

export type ApproverChoices = { supported: boolean; members: ApproverMember[] }

// Who may answer the approvals of this coworker: the members its Box is open to, the owner marked. A
// coworker whose conversations are each member's own has nobody else to address them to. It throws when
// they cannot be read: nobody to choose from would hide the member chosen before.
export async function getApproverChoicesAction(agentId: string): Promise<ApproverChoices> {
    const ctx = await requireCoworkerConfigContext('view')
    const { conn } = await resolveAgentTarget(agentId)
    const [supported, members, { data: memberships, error }] = await Promise.all([supportsApprover(conn), listMentionMembers(ctx, agentId), selectWorkspaceMembers(createServiceRoleClient(), ['user_id', 'role'] as const, { workspace_id: ctx.workspace.id })])
    if (error) throw new Error(error.message)
    const ownerId = earliestAdminFirst(memberships ?? [])?.user_id
    return { supported, members: members.filter(member => member.canSee).map(member => ({ id: member.id, name: member.name, photo: member.avatarUrl, owner: member.id === ownerId })) }
}

export type AwaitedApprover = { name: string; photo: string | null }

// The member a card of this coworker still waits on: the approver it names has to be the one the
// coworker has now, and still reach it, since the engine frees the cards of any other. Null leaves the
// card to whoever is in the chat, which a failed read does too: the engine keeps the last word.
export async function getAwaitedApproverAction(agentId: string, approverId: string): Promise<AwaitedApprover | null> {
    try {
        const ctx = await requireWorkspaceContext()
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actorFromContext(ctx))
        const configured = (await engineGetAgent(conn, engineAgentId)).config.approver
        if (configured?.id !== approverId) return null
        const approver = await heldApprover(conn, engineAgentId, configured)
        if (!approver) return null
        const identity = (await resolveWorkspaceIdentities(createServiceRoleClient(), ctx.workspace.id, [approver.id])).get(approver.id)
        return { name: identity?.name ?? approver.name, photo: identity?.avatarUrl ?? null }
    } catch {
        return null
    }
}

// `null` gives the approvals back to whoever is in the chat. The name goes with the id: the coworker
// tells the person in the chat who has to approve.
export async function setAgentApproverAction(agentId: string, memberId: string | null): Promise<SuccessResult> {
    try {
        const ctx = await requireCoworkerConfigContext('view')
        const { conn } = await resolveAgentTarget(agentId, 'manage')
        if (!(await supportsApprover(conn))) return { success: false, ...refusal('approverNeedsUpdate') }
        if (memberId === null) return updateAgentConfigAction(agentId, { approver: null })
        const member = (await listMentionMembers(ctx, agentId)).find(candidate => candidate.id === memberId && candidate.canSee)
        if (!member) return { success: false, ...refusal('approverNotReached') }
        return updateAgentConfigAction(agentId, { approver: { id: member.id, name: member.name.slice(0, PROFILE_NAME_MAX) } })
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
}
