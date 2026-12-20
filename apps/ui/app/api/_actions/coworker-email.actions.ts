'use server'

import { assertAgentInWorkspace } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import type { Database } from '@/app/api/database.types'
import { ensureCoworkerAddress } from '@/lib/email/coworker-address'
import { isUnknownSenderPolicy, normalizeSenders, type CoworkerEmailSettings, type UnknownSenderPolicy } from '@/lib/email/coworker-senders'
import { senderName } from '@/lib/email/sender'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'

type AgentUpdate = Database['public']['Tables']['agents']['Update']

// Every member who reaches the coworker reads its address; the Chief of Staff, `foreman`, is reached
// by all. Null when the install sends no mail or the coworker is out of reach.
export async function getCoworkerEmailAction(agentId: string): Promise<CoworkerEmailSettings | null> {
    try {
        const agent = await assertAgentInWorkspace(agentId, 'use')
        return await ensureCoworkerAddress(createServiceRoleClient(), agent.id)
    } catch (err) {
        console.error('[coworker-email] address not read', err)
        return null
    }
}

// Who may write without asking, and the name its mail is signed with, are changed by whoever manages
// the coworker: its Box's managers, an admin for the Chief of Staff.
export async function updateCoworkerEmailAction(agentId: string, input: { senderName: string | null; allowedSenders: string[]; unknownSenders: UnknownSenderPolicy }): Promise<SuccessResult & { email?: CoworkerEmailSettings }> {
    try {
        const { agent } = await assertPermissionOnAgent(agentId, 'coworkers.edit')
        const allowedSenders = normalizeSenders(input.allowedSenders)
        if (!allowedSenders || !isUnknownSenderPolicy(input.unknownSenders)) return { success: false, ...refusal('invalidEmail') }
        const supabase = createServiceRoleClient()
        const { error } = await supabase.from('agents').update<AgentUpdate>({ email_sender_name: (typeof input.senderName === 'string' && senderName(input.senderName)) || null, email_allowed_senders: allowedSenders, email_unknown_senders: input.unknownSenders }).eq('id', agent.id)
        if (error) throw new Error(`Failed to save the email settings of coworker ${agent.id}: ${error.message}`)
        const email = await ensureCoworkerAddress(supabase, agent.id)
        return email ? { success: true, email } : { success: false, ...refusal('generic') }
    } catch (err) {
        return { success: false, ...refusalOf(err) }
    }
}
