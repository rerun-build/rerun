import { engineTerminalRequestSchema } from '@rerun/contracts'

import { confirmTerminal } from '@/app/api/_services/terminal.service'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { bearerToken } from '@/lib/secure-compare'

// Whether the terminal a machine is about to open, or keeps open, is one this hub granted, to someone who
// still may have it.
export const dynamic = 'force-dynamic'

export async function POST(req: Request): Promise<Response> {
    const engine = await authenticateEngineToken(bearerToken(req))
    if (!engine) return new Response('Unauthorized', { status: 401 })
    const asked = engineTerminalRequestSchema.safeParse(await req.json().catch(() => null))
    if (!asked.success) return new Response('Invalid request', { status: 400 })
    try {
        return Response.json(await confirmTerminal(engine.workspaceId, asked.data.grant, asked.data.opening))
    } catch (err) {
        // The machine closes a terminal that is refused: an answer that could not be read is not a refusal.
        console.error('[terminal] could not say whether a terminal may be open', err)
        return new Response('Try again later', { status: 503 })
    }
}
