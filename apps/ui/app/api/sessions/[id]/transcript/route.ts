import { UnauthenticatedError } from '@/app/api/_auth/ownership'
import { readSessionMessages, readSessionTail } from '@/app/api/_services/conversation.service'
import { tailTurnsOf } from '@/lib/chat/transcript-page'

export const dynamic = 'force-dynamic'

// The transcript alone, read again when the conversation on screen may have moved without this tab.
// A route rather than a server action, like the snapshot: actions from one page queue behind each other.
// `?from=<message id>` answers only what follows the last message of the user on screen (a
// `TranscriptTail`), and with `from` empty its last `?turns=` turns; without `from`, the whole
// transcript, as a tab opened before paging still asks.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
    const { id } = await params
    const query = new URL(req.url).searchParams
    const from = query.get('from')
    try {
        if (from !== null) return Response.json(await readSessionTail(id, from || null, tailTurnsOf(query)))
        return Response.json(await readSessionMessages(id))
    } catch (err) {
        if (err instanceof UnauthenticatedError) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        // A tail that failed must not read as an empty conversation: the chat would clear what it shows.
        return from !== null ? Response.json({ error: 'Unavailable' }, { status: 503 }) : Response.json([])
    }
}
