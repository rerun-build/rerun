import { endCall } from '@/lib/engine/client/sessions'
import { readCallRequest } from '@/lib/voice/call-route'
import { reportBestEffortFailure } from '@rerun/contracts'

// The phone hangs up: the engine lets go of the coworker's CLI it kept open for the call.
export async function POST(request: Request) {
    const call = await readCallRequest(request)
    if (call instanceof Response) return call
    const closed = await endCall(call.target.conn, call.target.engineAgentId, call.callId).catch((error: unknown) => {
        reportBestEffortFailure(error, 'voice call end', { agentId: call.agentId })
        return false
    })
    return Response.json({ closed })
}
