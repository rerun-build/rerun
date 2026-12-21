import 'server-only'

import { readExpiringQuery, signExpiringQuery } from '@/lib/og/image-signature'
import { capturePage } from '@/lib/og/shot'
import { REWIND_CARD_FORMATS } from '@rerun/contracts'
import { matchLocale, type Locale } from '@rerun/i18n'

export type RewindCardFormat = (typeof REWIND_CARD_FORMATS)[number]

// Laid out at half size and captured at 2x: 1080 x 1920 for a story, 2400 x 1260 for a link preview.
export const REWIND_CARD_SIZE: Record<RewindCardFormat, { width: number; height: number }> = {
    story: { width: 540, height: 960 },
    og: { width: 1200, height: 630 },
}
const REWIND_CARD_SCALE = 2
const LINK_LIFE_MS = 5 * 60_000

export const isRewindCardFormat = (value: unknown): value is RewindCardFormat => REWIND_CARD_FORMATS.includes(value as RewindCardFormat)

export type SignedRewindCard = { workspaceId: number; format: RewindCardFormat; locale: Locale | null }

// The render page draws the card of a workspace that has not made its Rewind public: only a short
// lived query our server signed opens it. It carries the language of whoever asked, since the
// screenshot service has neither their session nor their browser's language.
export function signedRewindCardQuery({ workspaceId, format, locale }: SignedRewindCard, now = Date.now()): string {
    return signExpiringQuery({ w: String(workspaceId), format, ...(locale ? { l: locale } : {}) }, LINK_LIFE_MS, now)
}

export function readSignedRewindCard(search: URLSearchParams, now = Date.now()): SignedRewindCard | null {
    const signed = readExpiringQuery(search, ['w', 'format', 'l'], now)
    const workspaceId = Number(signed?.w)
    if (!signed?.w || !Number.isInteger(workspaceId) || !isRewindCardFormat(signed.format)) return null
    return { workspaceId, format: signed.format, locale: matchLocale(signed.l) }
}

// The card of the workspace's Rewind as a picture to keep, drawn by the screenshot service.
export async function rewindCardResponse(req: Request, card: SignedRewindCard, year: number): Promise<Response> {
    const size = REWIND_CARD_SIZE[card.format]
    const capture = await capturePage(`/render/rewind?${signedRewindCardQuery(card)}`, { requestUrl: req.url, ...size, scale: REWIND_CARD_SCALE, format: 'png', fresh: true })
    return new Response(new Uint8Array(capture.body), {
        headers: {
            'Content-Type': capture.contentType,
            'Content-Disposition': `attachment; filename="rewind-${year}.png"`,
            'Cache-Control': 'private, no-store',
        },
    })
}
