import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { uiStreamHeaders } from '@/lib/chat/send-turn'
import { reconnectRun } from '@/lib/engine/client'

export async function GET(request: Request) {
    const url = new URL(request.url)
    const runId = url.searchParams.get('runId')
    const agentId = url.searchParams.get('agentId')

    if (!runId || !agentId) {
        return new Response(null, { status: 204 })
    }

    const target = await resolveRunTarget(agentId).catch(() => null)
    if (!target) {
        return new Response(null, { status: 204 })
    }

    let engineRes: Response
    try {
        engineRes = await reconnectRun(target.conn, target.engineAgentId, runId)
    } catch {
        return new Response(null, { status: 204 })
    }

    if (engineRes.status === 204 || !engineRes.ok || !engineRes.body) {
        return new Response(null, { status: 204 })
    }

    return new Response(engineRes.body, { headers: uiStreamHeaders(engineRes) })
}
