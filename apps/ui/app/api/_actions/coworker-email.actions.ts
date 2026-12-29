'use server'

import { assertAgentInWorkspace } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent, requirePermission } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { coworkerAddressAvailability, coworkerEmailDomainOf, ensureCoworkerAddress, renewCoworkerAddress, workspaceReceivesMail } from '@/lib/email/coworker-address'
import { isUnknownSenderPolicy, normalizeSenders, type CoworkerEmailSettings, type CoworkerEmailState, type UnknownSenderPolicy } from '@/lib/email/coworker-senders'
import { coworkerEmailDomain, senderName } from '@/lib/email/sender'
import { failureOf, refusal, refusalOf, type ActionFailure, type SuccessResult } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { isCoworkerMailLevel, type CoworkerAddressCheck, type CoworkerMailLevel } from '@rerun/contracts'

type AgentUpdate = Database['public']['Tables']['agents']['Update']
type WorkspaceUpdate = Database['public']['Tables']['workspaces']['Update']

// Every member who reaches the coworker reads its address; the Chief of Staff, `foreman`, is reached
// by all. Null when the install sends no mail or the coworker is out of reach.
export async function getCoworkerEmailAction(agentId: string): Promise<CoworkerEmailState | null> {
    try {
        const agent = await assertAgentInWorkspace(agentId, 'use')
        const supabase = createServiceRoleClient()
        const [email, workspaceReceives] = await Promise.all([ensureCoworkerAddress(supabase, agent.id), workspaceReceivesMail(supabase, agent.workspace_id)])
        return email ? { ...email, workspaceReceives } : null
    } catch (err) {
        console.error('[coworker-email] address not read', err)
        return null
    }
}

// Who may write without asking, what a mail may make it do, and the name its mail is signed with, are
// changed by whoever manages the coworker: its Box's managers, an admin for the Chief of Staff.
export async function updateCoworkerEmailAction(agentId: string, input: { senderName: string | null; allowedSenders: string[]; unknownSenders: UnknownSenderPolicy; level: CoworkerMailLevel }): Promise<SuccessResult & { email?: CoworkerEmailSettings }> {
    try {
        const { agent } = await assertPermissionOnAgent(agentId, 'coworkers.edit')
        const allowedSenders = normalizeSenders(input.allowedSenders)
        if (!allowedSenders || !isUnknownSenderPolicy(input.unknownSenders) || !isCoworkerMailLevel(input.level)) return { success: false, ...refusal('invalidEmail') }
        const supabase = createServiceRoleClient()
        const { error } = await supabase.from('agents').update<AgentUpdate>({ email_sender_name: (typeof input.senderName === 'string' && senderName(input.senderName)) || null, email_allowed_senders: allowedSenders, email_unknown_senders: input.unknownSenders, email_level: input.level }).eq('id', agent.id)
        if (error) throw new Error(`Failed to save the email settings of coworker ${agent.id}: ${error.message}`)
        const email = await ensureCoworkerAddress(supabase, agent.id)
        return email ? { success: true, email } : { success: false, ...refusal('generic') }
    } catch (err) {
        return { success: false, ...refusalOf(err) }
    }
}

// A fresh address in place of the coworker's, by whoever manages it: the old one reaches nobody from
// then on.
export async function newCoworkerAddressAction(agentId: string): Promise<SuccessResult & { email?: CoworkerEmailSettings }> {
    try {
        const { agent } = await assertPermissionOnAgent(agentId, 'coworkers.edit')
        const email = await renewCoworkerAddress(createServiceRoleClient(), agent.id)
        return email ? { success: true, email } : { success: false, ...refusal('generic') }
    } catch (err) {
        return { success: false, ...refusalOf(err) }
    }
}

// The admin's switch for every coworker's mail, read by any member. Null when the install sends no
// mail: the Privacy page then shows no such switch.
export async function loadWorkspaceInboundMailAction(): Promise<{ ok: true; receives: boolean | null } | ActionFailure> {
    try {
        const { workspace } = await requireWorkspaceContext()
        if (!coworkerEmailDomain()) return { ok: true, receives: null }
        return { ok: true, receives: await workspaceReceivesMail(createServiceRoleClient(), workspace.id) }
    } catch (err) {
        return failureOf(err)
    }
}

export async function saveWorkspaceInboundMailAction(receives: boolean): Promise<{ ok: true } | ActionFailure> {
    try {
        const { workspace } = await requirePermission('workspace.settings', 'adminOnlySettings')
        const { error } = await createServiceRoleClient().from('workspaces').update<WorkspaceUpdate>({ coworker_mail_enabled: receives === true }).eq('id', workspace.id)
        if (error) throw new Error(`Failed to save whether workspace ${workspace.id} receives mail: ${error.message}`)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

// The domain a new coworker's address would be on, asked by whoever may create one. Null when the
// install sends no mail: the New coworker dialog then asks for no address. Undefined when it could not
// be read: the dialog asks again the next time it opens.
export async function newCoworkerAddressDomainAction(): Promise<string | null | undefined> {
    try {
        const ctx = await requireFeatureContext('createCoworkers')
        return await coworkerEmailDomainOf(ctx.workspace.id)
    } catch (err) {
        console.error('[coworker-email] domain not read', err)
        return undefined
    }
}

// Whether an address is still free while it is typed, and else what is. Null when it could not be
// checked: the field says so and asks again.
export async function checkCoworkerAddressAction(input: { localPart: string; boxName?: string | null }): Promise<CoworkerAddressCheck | null> {
    try {
        const ctx = await requireFeatureContext('createCoworkers')
        return await coworkerAddressAvailability(createServiceRoleClient(), String(input.localPart), { workspaceId: ctx.workspace.id, boxName: typeof input.boxName === 'string' ? input.boxName : null })
    } catch (err) {
        console.error('[coworker-email] address not checked', err)
        return null
    }
}
