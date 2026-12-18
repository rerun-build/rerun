import { ROUTE_UNAVAILABLE, routeRequestSchema } from '@rerun/contracts'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { routeMessage } from '@/lib/ai/route'
import { aiHelperOn } from '@/lib/workspace/ai-data.server'

// Where an engine asks which route of Smart routing the first message of a conversation belongs to.
// Called with the engine's RERUN_API_KEY. Never an error the engine would have to handle once it is
// authenticated: every failure answers `unavailable`, and the run takes its fallback model.
export const dynamic = 'force-dynamic'

export async function POST(req: Request): Promise<Response> {
    const header = req.headers.get('authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    let body: unknown
    try {
        body = await req.json()
    } catch {
        return Response.json({ error: 'Invalid JSON' }, { status: 400 })
    }
    const parsed = routeRequestSchema.safeParse(body)
    if (!parsed.success) return Response.json({ error: 'Invalid payload' }, { status: 400 })

    const engine = await authenticateEngineToken(token)
    if (!engine) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    // Smart routing turned off: the engine runs the coworker's own model.
    if (!(await aiHelperOn(engine.workspaceId, 'routing'))) return Response.json(ROUTE_UNAVAILABLE)
    return Response.json(await routeMessage(parsed.data))
}
