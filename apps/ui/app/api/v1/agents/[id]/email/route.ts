import { actorFromContext, assertAgentInWorkspace } from '@/app/api/_auth/access'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { ensureCoworkerAddress } from '@/lib/email/coworker-address'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The address is written by the hub the first time it is read: a member may not write it.
export const GET = apiRoute(mobileApi.getAgentEmail, { auth: 'member' }, async ({ ctx, params }) => {
    const agent = await assertAgentInWorkspace(params.id, 'use', actorFromContext(ctx))
    return { address: (await ensureCoworkerAddress(createServiceRoleClient(), agent.id))?.address ?? null }
})
