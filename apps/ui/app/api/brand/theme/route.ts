import { z } from 'zod'

import { servedThemeCss } from '@/ee/services/organization-theme.service'

export const dynamic = 'force-dynamic'

const querySchema = z.object({ o: z.guid(), v: z.string().regex(/^[0-9a-f]{12}$/) })

// The theme of an organization's clients, at an address that changes with it: kept by browsers and
// CDNs for a year, never loaded by the organization's own console.
export async function GET(request: Request) {
    const params = new URL(request.url).searchParams
    const query = querySchema.safeParse({ o: params.get('o'), v: params.get('v') })
    if (!query.success) return new Response(null, { status: 400 })

    const served = await servedThemeCss(query.data.o)
    if (!served) return new Response(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } })
    // An address of a theme that changed since: today's, for a minute only.
    const cacheControl = served.version === query.data.v ? 'public, max-age=31536000, immutable' : 'public, max-age=60'
    return new Response(served.css, { headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' } })
}
