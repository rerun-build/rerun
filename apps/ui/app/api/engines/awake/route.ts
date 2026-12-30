import { after } from 'next/server'

import { deliverHeldSignals } from '@/app/api/_services/held-signals-delivery.service'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { bearerToken } from '@/lib/secure-compare'

// Said with a machine's own key, which names its workspace: that workspace is awake, what reached it in
// its sleep can be delivered.
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function POST(req: Request): Promise<Response> {
    const engine = await authenticateEngineToken(bearerToken(req))
    if (!engine) return new Response('Unauthorized', { status: 401 })
    after(() => deliverHeldSignals(engine.workspaceId).catch(err => console.error('[held-signals] nothing delivered', engine.workspaceId, err)))
    return Response.json({ ok: true })
}
