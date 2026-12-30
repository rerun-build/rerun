import { AuthorizationError } from '@/app/api/_auth/ownership'
import { vaultSignInServer } from '@/app/api/_services/mcp-sign-in.service'

export const dynamic = 'force-dynamic'

// The entry of the Vault the sign-in card of the web chat names, null for a server of the coworker's own. A
// route rather than a server action, like mcp-status: the server is dialed, unless `probe=off`, and actions
// of a page queue.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
    const { id } = await params
    const query = new URL(req.url).searchParams
    try {
        return Response.json({ entry: await vaultSignInServer(id, query.get('name') ?? '', undefined, { probe: query.get('probe') !== 'off' }) })
    } catch (err) {
        if (err instanceof AuthorizationError) return Response.json({ error: err.message }, { status: 404 })
        return Response.json({ error: err instanceof Error ? err.message : 'Engine unreachable' }, { status: 502 })
    }
}
