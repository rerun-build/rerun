import { publishedOriginOf } from '@/lib/published/origin'
import { streamPublishedFile, WAITING_REFRESH_SECONDS } from '@/lib/published/respond'
import { loadPublished } from '@/lib/published/gate'
import { createClient } from '@/supabase/server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { readSettledUser } from '@/lib/auth/two-step/gate'

// The first links a coworker shared, before every link had its own host. Where a publish host is
// configured they all lead there, which checks the access. Without one (staging, a self-hosted app
// with no wildcard domain) there is no host to hold a gate's cookie: a public file is
// passed on as it is, and any other only to a signed-in member of its workspace.
export const dynamic = 'force-dynamic'

async function isMember(workspaceId: number): Promise<boolean> {
    const user = await readSettledUser(await createClient())
    if (!user || user.is_anonymous) return false
    const { data: membership } = await selectMaybeSingle(createServiceRoleClient(), 'workspace_members', ['user_id'] as const, { user_id: user.id, workspace_id: workspaceId })
    return !!membership
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
    const { slug } = await params
    const entry = await loadPublished(slug)
    if (!entry) return new Response('Not found', { status: 404 })

    const origin = await publishedOriginOf(entry)
    if (origin) return Response.redirect(`${origin}/`, 302)

    if (entry.kind === 'site') return new Response('Not found', { status: 404 })
    if (entry.access !== 'public' && !(await isMember(entry.workspace_id))) return new Response('Not found', { status: 404 })

    const answer = await streamPublishedFile(entry, request)
    // Opened in a tab, it asks again on its own: no page can wrap it on the app's origin.
    if (answer.status === 503) answer.headers.set('Refresh', String(WAITING_REFRESH_SECONDS))
    return answer
}
