import { actorFromContext, assertAgentInWorkspace } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { coworkerEmailViewOf } from '@/app/api/_services/coworker-email-view.service'
import { setMailLevel } from '@/lib/apps/wake-triggers'
import { ensureCoworkerAddress } from '@/lib/email/coworker-address'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The address is written by the hub the first time it is read: a member may not write it.
export const GET = apiRoute(mobileApi.getAgentEmail, { auth: 'member' }, async ({ ctx, params }) => {
    const actor = actorFromContext(ctx)
    const agent = await assertAgentInWorkspace(params.id, 'use', actor)
    return coworkerEmailViewOf(agent, await ensureCoworkerAddress(createServiceRoleClient(), agent.id), actor)
})

export const PATCH = apiRoute(mobileApi.updateAgentEmailLevel, { auth: 'member' }, async ({ ctx, params, body }) => {
    const actor = actorFromContext(ctx)
    const { agent } = await assertPermissionOnAgent(params.id, 'coworkers.edit', actor)
    const supabase = createServiceRoleClient()
    if (!(await ensureCoworkerAddress(supabase, agent.id))) throw new ApiError(404, 'This coworker has no email address')
    await setMailLevel(supabase, agent, body.level)
    return coworkerEmailViewOf(agent, await ensureCoworkerAddress(supabase, agent.id), actor)
})
