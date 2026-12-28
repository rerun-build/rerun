import { endApiCall, readCaller } from '@/lib/voice/api-call'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ callId: string }> }): Promise<Response> {
    const caller = await readCaller(request, (await params).callId)
    if (caller instanceof Response) return caller
    return Response.json({ closed: await endApiCall(caller) })
}
