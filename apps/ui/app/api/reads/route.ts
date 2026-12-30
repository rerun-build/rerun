import { AppError } from '@/lib/i18n/action-error'
import { withRequestMemo } from '@/lib/server/request-memo'
import { getSessionIdentity } from '@/supabase/session/getServerSession'

import { type HubReadLine, parseHubRead } from './reads'

const HEADERS = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }

const answer = (line: HubReadLine) => Response.json(line, { headers: HEADERS })

// One read of a panel, `{ name, args }`, answered like a part of `/api/bootstrap`: its data, or the code
// of the refusal. A POST because a path, a search or a filter would otherwise end up in access logs.
export async function POST(request: Request): Promise<Response> {
    const read = parseHubRead(await request.json().catch(() => null))
    if (!read) return Response.json({ error: 'Unknown read' }, { status: 400 })

    return withRequestMemo(async () => {
        if (!(await getSessionIdentity())) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        try {
            return answer({ data: (await read.run()) ?? null })
        } catch (err) {
            if (err instanceof AppError) return answer({ error: err.code })
            console.error(`[reads] ${read.name} failed`, err)
            return answer({ error: 'generic' })
        }
    })
}
