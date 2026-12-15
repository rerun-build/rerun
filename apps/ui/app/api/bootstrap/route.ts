import { AppError } from '@/lib/i18n/action-error'
import { withRequestMemo } from '@/lib/server/request-memo'
import { getSessionIdentity } from '@/supabase/session/getServerSession'
import { parseBootPart, readPart, type BootLine, type BootRequest } from './parts'

// Private to the caller, never cached, and readable by our own pages only: a GET carries the session
// cookie (SameSite=Lax) from another site too, but without CORS that site never sees the answer.
const HEADERS = { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }

// Enough for a board and its column; a longer list is not one this app sends.
const MAX_PARTS = 24

function errorCodeOf(err: unknown): string {
    return err instanceof AppError ? err.code : 'generic'
}

// `GET /api/bootstrap?parts=machineDisk,agentThreads:foreman`: the parts asked for, read side by side under one
// read of the session, each one still checking what its action checked.
export async function GET(request: Request): Promise<Response> {
    const asked = [...new Set(new URL(request.url).searchParams.get('parts')?.split(',') ?? [])]
    const parts = asked.map(parseBootPart).filter((part): part is BootRequest => part !== null)
    if (parts.length === 0 || parts.length !== asked.length || parts.length > MAX_PARTS) return Response.json({ error: 'Unknown part' }, { status: 400 })

    return withRequestMemo(async () => {
        if (!(await getSessionIdentity())) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        const encoder = new TextEncoder()
        const body = new ReadableStream<Uint8Array>({
            async start(controller) {
                await Promise.all(
                    parts.map(async part => {
                        let line: BootLine
                        try {
                            line = { key: part.key, data: (await readPart(part)) ?? null }
                        } catch (err) {
                            if (!(err instanceof AppError)) console.error(`[bootstrap] ${part.name} failed`, err)
                            line = { key: part.key, error: errorCodeOf(err) }
                        }
                        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
                    }),
                )
                controller.close()
            },
        })
        return new Response(body, { headers: HEADERS })
    })
}
