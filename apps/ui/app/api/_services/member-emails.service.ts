import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'

type Client = SupabaseClient<Database>

const MEMBER_EMAILS_TTL_MS = 5 * 60_000
const memberEmailsCache = new Map<number, { at: number; byEmail: Map<string, string> }>()

// The workspace's members by email, read from the auth users: a workspace counts a few dozen at
// most, and the answer is kept five minutes.
export async function memberIdsByEmail(supabase: Client, workspaceId: number): Promise<Map<string, string>> {
    const cached = memberEmailsCache.get(workspaceId)
    if (cached && Date.now() - cached.at < MEMBER_EMAILS_TTL_MS) return cached.byEmail
    const { data: members, error } = await selectWorkspaceMembers(supabase, ['user_id'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(`Failed to read the members of workspace ${workspaceId}: ${error.message}`)
    const byEmail = new Map<string, string>()
    await Promise.all(
        (members ?? []).map(async member => {
            const { data, error: userError } = await supabase.auth.admin.getUserById(member.user_id)
            if (userError) throw new Error(`Failed to read the email of member ${member.user_id}: ${userError.message}`)
            const email = data.user?.email?.toLowerCase()
            if (email) byEmail.set(email, member.user_id)
        }),
    )
    memberEmailsCache.set(workspaceId, { at: Date.now(), byEmail })
    return byEmail
}
