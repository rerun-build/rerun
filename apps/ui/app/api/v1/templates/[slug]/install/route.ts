import { actorFromContext } from '@/app/api/_auth/access'
import { assertPermissionInSpace } from '@/app/api/_auth/permissions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { installTemplate } from '@/lib/templates/install'
import { assertTemplateInstallable } from '@/lib/templates/install-guard'
import { assertActorFeature } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The web's install, from the phone: creating coworkers in the Box, a template this workspace is
// offered, and a plan, all checked here as for the web's action. The server picks their cells.
export const POST = apiRoute(mobileApi.installTemplate, { auth: 'member' }, async ({ ctx, params, body }) => {
    const actor = actorFromContext(ctx)
    await assertActorFeature(actor, 'createCoworkers')
    await assertPermissionInSpace(body.spaceId, 'coworkers.create', actor)
    const supabase = createServiceRoleClient()
    await assertTemplateInstallable(supabase, params.slug, { workspaceId: ctx.workspace.id, userId: ctx.userId, isPlatformAdmin: false, organizationStaff: !!ctx.organizationStaff })
    return installTemplate(supabase, params.slug, { workspaceId: ctx.workspace.id, spaceId: body.spaceId, actor })
})
