import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { coworkerAddressAvailability, coworkerEmailDomainOf } from '@/lib/email/coworker-address'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { mobileApi, type CoworkerAddressAvailability } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The app's twin of the web's check: the domain a new coworker's address is on, and whether the one
// typed is free. Addresses are unique across every workspace, so only the answer leaves the hub.
export const GET = apiRoute(mobileApi.checkCoworkerAddress, { auth: 'member' }, async ({ ctx, query }): Promise<CoworkerAddressAvailability> => {
    const domain = await coworkerEmailDomainOf(ctx.workspace.id)
    if (!domain || !query.localPart) return { domain, available: false, suggestions: [] }
    const supabase = createServiceRoleClient()
    const box = query.spaceId ? (await selectMaybeSingle(supabase, 'spaces', ['name'] as const, { id: query.spaceId, workspace_id: ctx.workspace.id })).data : null
    return { domain, ...(await coworkerAddressAvailability(supabase, query.localPart, { workspaceId: ctx.workspace.id, boxName: box?.name })) }
})
