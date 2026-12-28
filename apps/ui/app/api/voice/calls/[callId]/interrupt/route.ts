import { interruptCall, readCaller } from '@/lib/voice/api-call'

export const dynamic = 'force-dynamic'

// The caller talks over the coworker: its voice stops and its run is cancelled.
export async function POST(request: Request, { params }: { params: Promise<{ callId: string }> }): Promise<Response> {
    const caller = await readCaller(request, (await params).callId)
    if (caller instanceof Response) return caller
    return Response.json({ interrupted: interruptCall(caller.call.callId) })
}
