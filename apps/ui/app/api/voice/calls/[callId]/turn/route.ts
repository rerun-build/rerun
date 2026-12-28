import { callTurnResponse, readCaller, readTurnInput } from '@/lib/voice/api-call'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// One turn of a call opened by start_call: what the caller said goes in, the answer streams back.
// `?conversationId=` names the conversation of an earlier turn, for a hub that restarted since.
export async function POST(request: Request, { params }: { params: Promise<{ callId: string }> }): Promise<Response> {
    const caller = await readCaller(request, (await params).callId)
    if (caller instanceof Response) return caller
    const input = await readTurnInput(request)
    if (input instanceof Response) return input
    return callTurnResponse(caller, input, request.signal, new URL(request.url).searchParams.get('conversationId') || null)
}
