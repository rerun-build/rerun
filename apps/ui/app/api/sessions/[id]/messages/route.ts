import { UnauthenticatedError } from '@/app/api/_auth/ownership'
import { readSessionPage } from '@/app/api/_services/conversation.service'

export const dynamic = 'force-dynamic'

// The turns before `?before=<message id>`, read as the person scrolls up a conversation. A route
// rather than a server action, like the snapshot: actions from one page queue behind each other.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
    const { id } = await params
    const before = new URL(req.url).searchParams.get('before')
    if (!before) return Response.json({ error: 'before is required' }, { status: 400 })
    try {
        const page = await readSessionPage(id, before)
        if (!page) return Response.json({ error: 'Message not found' }, { status: 404 })
        return Response.json(page)
    } catch (err) {
        if (err instanceof UnauthenticatedError) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        return Response.json({ error: 'Unavailable' }, { status: 503 })
    }
}
