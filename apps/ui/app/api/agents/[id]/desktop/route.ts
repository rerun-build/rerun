import { desktopSocketRequestSchema } from '@rerun/contracts'

import { openDesktopAction } from '@/app/api/_actions/desktop.actions'
import { withRequestMemo } from '@/lib/server/request-memo'

export const dynamic = 'force-dynamic'

// The socket to a coworker's screen. A route rather than a server action: starting the screen can take
// 45 s, and every action of the page would wait behind it.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
    const { id } = await params
    const body = desktopSocketRequestSchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return Response.json({ error: 'Invalid body' }, { status: 400 })
    return Response.json(await withRequestMemo(() => openDesktopAction(id, body.data.mode, body.data.timeZone)), { headers: { 'cache-control': 'private, no-store' } })
}
