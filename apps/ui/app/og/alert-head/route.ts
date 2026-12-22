import { ALERT_HEAD_SIZE } from '@/lib/og/alert-head'
import { readAlertHeadRequest } from '@/lib/og/alert-head-image'
import { captureOgCard, OG_VERSION, readOgRequest } from '@/lib/og/capture'
import { CARD_SCALE } from '@/lib/og/size'

export const runtime = 'nodejs'

// The head an alert email opens on: the account or the app in question, linked to the brand. Built
// with `alertHeadUrl`, which signs it.
export async function GET(req: Request) {
    const request = readAlertHeadRequest(new URL(req.url).searchParams)
    if (!request) return new Response('Invalid or unsigned alert head URL', { status: 403 })

    const { fresh } = readOgRequest(req)
    return captureOgCard({
        req,
        // `v` is the art version the request signs: the capture cache is keyed on `og` instead.
        renderPath: `/render/alert-head?${request.query}&og=${OG_VERSION}`,
        cacheKey: `alert-head:${request.query}:${OG_VERSION}`,
        format: 'png',
        fresh,
        label: 'alert-head',
        size: { ...ALERT_HEAD_SIZE, scale: CARD_SCALE },
        palette: true,
    })
}
