import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { requireLightSessionActor } from '@/app/api/_auth/access'
import { readInPassing } from '@/lib/published/source'
import { assertPublishedLinkInReach } from '@/lib/services/publish'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

const notFound = () => Response.json({ error: 'File not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })

// The capture of a published link, for whoever may see that link in a list. It is read here and not on
// the link's own host because the mobile app signs an image only on this route of the hub.
export async function readPublishedThumbnail(url: URL): Promise<Response> {
    const slug = url.searchParams.get('slug')
    if (!slug) return notFound()
    try {
        const actor = await requireLightSessionActor()
        await assertPublishedLinkInReach(actor, slug)
        const { data: link } = await selectMaybeSingle(createServiceRoleClient(), 'published_files', ['workspace_id', 'agent_id', 'stored_on', 'thumbnail_key'] as const, { workspace_id: actor.workspaceId, slug })
        const image = link?.thumbnail_key && (await readInPassing(link, link.thumbnail_key))
        if (!image) return notFound()
        // Each version of the page has its own address (`v`).
        return new Response(new Uint8Array(image), { headers: { 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' } })
    } catch (err) {
        if (err instanceof UnauthenticatedError) return Response.json({ error: 'Unauthorized', code: 'notAuthenticated' }, { status: 401 })
        if (err instanceof AuthorizationError) return notFound()
        throw err
    }
}
