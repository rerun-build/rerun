import { readSharedCoworker } from '@/app/api/_services/coworker-share.service'
import { captureOgCard, OG_VERSION, ogFallbackResponse, readOgRequest } from '@/lib/og/capture'

export const runtime = 'nodejs'

// The link preview of a shared coworker, drawn from what its page shows.
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const { format, fresh } = readOgRequest(req)
    if (!(await readSharedCoworker(slug))) return ogFallbackResponse(req)

    return captureOgCard({
        req,
        renderPath: `/render/coworker-share?slug=${encodeURIComponent(slug)}&format=og&v=${OG_VERSION}`,
        cacheKey: `coworker-share:${slug}:${format}:${OG_VERSION}`,
        format,
        fresh,
        label: 'coworker-share',
    })
}
