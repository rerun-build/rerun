import { speechAvailable } from '@/lib/ai/speak'
import { readCallRequest } from '@/lib/voice/call-route'
import { mintCallToken } from '@/lib/voice/call-token'

// The phone starts a call: the hub checks it may reach the coworker, and signs the sentences to come.
export async function POST(request: Request) {
    const call = await readCallRequest(request)
    if (call instanceof Response) return call
    return Response.json({ token: mintCallToken({ workspaceId: call.actor.workspaceId, agentId: call.agentId, callId: call.callId }), speech: speechAvailable() })
}
