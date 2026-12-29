import { z } from 'zod'

import { emailExpertHireRequest } from '@/ee/services/expert-hire-request.service'
import { secretMatches } from '@/lib/secure-compare'

const bodySchema = z.object({ requestId: z.guid() })

// Called by the landing once a visitor's request to an expert is saved: the emails are sent from here.
// Service to service, hence a shared secret rather than a session, and only the id of the request: what
// is written to the owners is read back from the database.
export async function POST(req: Request): Promise<Response> {
    const secret = process.env.EXPERTS_PREFILL_SECRET
    if (!secret) return Response.json({ error: 'EXPERTS_PREFILL_SECRET is not configured' }, { status: 500 })
    if (!secretMatches(req.headers.get('x-experts-secret'), secret)) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const body = bodySchema.safeParse(await req.json().catch(() => null))
    if (!body.success) return Response.json({ error: 'requestId is required' }, { status: 400 })

    return Response.json({ outcome: await emailExpertHireRequest(body.data.requestId) })
}
