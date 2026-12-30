import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { rerunClientRefresh } from '@/lib/oauth/rerun-client-refresh'
import { minuteWindow, tooManyCalls } from '@/lib/rate-limit/window'
import { bearerToken } from '@/lib/secure-compare'

// A fresh token for a client Rerun owns, asked with the engine key. The body and the answer are
// secrets: never cached, never logged.
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

// Every workspace refreshes with the same OAuth apps: one that loops must not get them limited for all.
const workspaceRefreshes = minuteWindow(60, key => console.warn('[mcp-refresh] a workspace is over its refreshes of the minute', { workspaceId: key }))

export async function POST(req: Request): Promise<Response> {
    const engine = await authenticateEngineToken(bearerToken(req))
    if (!engine) return new Response('Unauthorized', { status: 401, headers: NO_STORE })
    const retryAfter = workspaceRefreshes.retryAfterSeconds(String(engine.workspaceId))
    if (retryAfter !== null) return Response.json({ error: tooManyCalls(retryAfter) }, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(retryAfter) } })
    const body = (await req.json().catch(() => null)) as { clientId?: unknown; refreshToken?: unknown; resource?: unknown } | null
    if (typeof body?.clientId !== 'string' || typeof body.refreshToken !== 'string') return new Response('Bad Request', { status: 400, headers: NO_STORE })
    const resource = typeof body.resource === 'string' ? body.resource : undefined
    const outcome = await rerunClientRefresh(body.clientId, body.refreshToken, resource)
    if (outcome === null) return new Response('Unknown client', { status: 403, headers: NO_STORE })
    if (outcome.ok) return Response.json(outcome.token, { headers: NO_STORE })
    return new Response(null, { status: outcome.refused ? 409 : 502, headers: NO_STORE })
}
