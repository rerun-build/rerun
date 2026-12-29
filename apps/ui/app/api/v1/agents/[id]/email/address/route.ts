import { actorFromContext } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { coworkerEmailViewOf } from '@/app/api/_services/coworker-email-view.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { renewCoworkerAddress } from '@/lib/email/coworker-address'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A fresh address in place of the coworker's: the old one reaches nobody from then on.
export const POST = apiRoute(mobileApi.newAgentEmailAddress, { auth: 'member' }, async ({ ctx, params }) => {
    const actor = actorFromContext(ctx)
    const { agent } = await assertPermissionOnAgent(params.id, 'coworkers.edit', actor)
    const email = await renewCoworkerAddress(createServiceRoleClient(), agent.id)
    if (!email) throw new ApiError(404, 'This coworker has no email address')
    return coworkerEmailViewOf(agent, email, actor)
})
