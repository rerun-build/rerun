import 'server-only'

import type { CoworkerEmailView } from '@rerun/contracts'

import type { AccessedAgent, Actor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { workspaceReceivesMail } from '@/lib/email/coworker-address'
import type { CoworkerEmailSettings } from '@/lib/email/coworker-senders'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// Only a refusal means the member may not change it: a failure to read it fails the call.
async function canManageEmail(agent: AccessedAgent, actor: Actor): Promise<boolean> {
    try {
        await assertPermissionOnAgent(agent.id, 'coworkers.edit', actor)
        return true
    } catch (err) {
        if (err instanceof AuthorizationError) return false
        throw err
    }
}

// What the app shows of the address: its level, whether the workspace receives mail at all, and whether
// this member may change them.
export async function coworkerEmailViewOf(agent: AccessedAgent, email: CoworkerEmailSettings | null, actor: Actor): Promise<CoworkerEmailView> {
    if (!email) return { address: null }
    const [workspaceReceives, canManage] = await Promise.all([workspaceReceivesMail(createServiceRoleClient(), agent.workspace_id), canManageEmail(agent, actor)])
    return { address: email.address, level: email.level, workspaceReceives, canManage }
}
