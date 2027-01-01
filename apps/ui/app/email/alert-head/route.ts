import { RERUN_BRAND } from '@rerun/contracts'

import { workspaceBrand } from '@/lib/brand/workspace'
import { readAlertHeadRequest, type AlertHeadRequest } from '@/lib/og/alert-head-image'
import { alertHeadStill } from '@/lib/og/alert-head-still'
import { alertHeadSubject } from '@/lib/og/alert-head-subject'
import { createOgCache } from '@/lib/og/render-cache'

export const runtime = 'nodejs'

type Head = { png: Buffer; complete: boolean }

const heads = createOgCache({ ttlMs: 60 * 60 * 1000, maxEntries: 100 })

// One drawing per address at a time: every recipient of an alert shares it, and their mail clients ask for it at once.
const drawings = new Map<string, Promise<Head>>()

async function draw(request: AlertHeadRequest): Promise<Head> {
    const [known, brand] = await Promise.all([alertHeadSubject(request.subject), request.workspaceId === undefined ? RERUN_BRAND : workspaceBrand(request.workspaceId)])
    // An app the catalogue does not know leaves the state of the alert, and no name to draw.
    const drawn = known ?? { subject: { kind: 'state' } as const, label: '' }
    const still = await alertHeadStill({ ...drawn, state: request.state, brand, dir: request.dir })
    const head = { png: still.png, complete: known !== null && still.complete }
    if (head.complete) heads.set(request.query, head.png, 'image/png')
    return head
}

function headOf(request: AlertHeadRequest): Head | Promise<Head> {
    const kept = heads.get(request.query)
    if (kept) return { png: kept.body, complete: true }
    const running = drawings.get(request.query)
    if (running) return running
    const started = draw(request).finally(() => drawings.delete(request.query))
    drawings.set(request.query, started)
    return started
}

// The head of an alert email whose capture (/og/alert-head) did not come back in time. Built with
// `alertHeadStillUrl`, which signs it, and linked without being asked for first: it always draws something.
export async function GET(req: Request) {
    const request = readAlertHeadRequest(new URL(req.url).searchParams)
    if (!request) return new Response('Invalid or unsigned alert head URL', { status: 403 })

    try {
        const { png, complete } = await headOf(request)
        return new Response(new Uint8Array(png), {
            headers: {
                'Content-Type': 'image/png',
                // The URL carries a version. A head a logo is missing from is asked for again soon.
                'Cache-Control': complete ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
            },
        })
    } catch (error) {
        console.error('[email] alert head could not be drawn', error)
        return new Response('Alert head unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } })
    }
}
