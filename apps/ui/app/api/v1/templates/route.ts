import { libraryRowsInScope, libraryScopeOf, libraryStatusesFor } from '@/lib/templates/library-scope'
import { toLibraryTemplates } from '@/lib/templates/library'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { mobileApi, type LibraryTemplateSummary } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The library the web shows this workspace, published templates only: a draft is previewed on the web.
export const GET = apiRoute(mobileApi.listTemplates, { auth: 'member' }, async ({ ctx }): Promise<LibraryTemplateSummary[]> => {
    const supabase = createServiceRoleClient()
    const scope = await libraryScopeOf(supabase, { workspaceId: ctx.workspace.id, organizationStaff: ctx.organizationStaff, userId: ctx.userId })
    const templates = toLibraryTemplates(await libraryRowsInScope(supabase, scope, libraryStatusesFor(false)))
    return templates.map(template => ({
        slug: template.slug,
        title: template.title,
        tagline: template.tagline,
        category: template.category,
        featured: template.featured,
        agentNames: template.archiveAgentNames,
        cardImageLightUrl: template.cardImageLightUrl,
        cardImageDarkUrl: template.cardImageDarkUrl,
    }))
})
