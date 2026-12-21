import 'server-only'

import { readExpiringQuery, signExpiringQuery } from '@/lib/og/image-signature'
import { capturePage } from '@/lib/og/shot'
import { COWORKER_SHARE_CARDS, COWORKER_SHARE_FORMATS, type CoworkerShareCardId, type CoworkerShareFormat } from '@rerun/contracts'
import { matchLocale, type Locale } from '@rerun/i18n'

// Laid out at half size and captured at 2x: 1080 x 1920 for a story, 1080 x 1080 for a post.
export const COWORKER_CARD_SIZE: Record<CoworkerShareFormat, { width: number; height: number }> = {
    story: { width: 540, height: 960 },
    square: { width: 540, height: 540 },
}
// A link preview, 2400 x 1260 once captured.
export const COWORKER_OG_SIZE = { width: 1200, height: 630 }
const CARD_SCALE = 2
const LINK_LIFE_MS = 5 * 60_000

export const isCoworkerShareCard = (value: unknown): value is CoworkerShareCardId => COWORKER_SHARE_CARDS.includes(value as CoworkerShareCardId)
export const isCoworkerShareFormat = (value: unknown): value is CoworkerShareFormat => COWORKER_SHARE_FORMATS.includes(value as CoworkerShareFormat)

export type SignedCoworkerCard = { workspaceId: number; agentId: string; userId: string; card: CoworkerShareCardId; format: CoworkerShareFormat; locale: Locale | null }

// The render page draws the card of a coworker whose page is not public: only a short lived query
// our server signed opens it. It carries the language of whoever asked, since the screenshot service
// has neither their session nor their browser's language.
export function signedCoworkerCardQuery({ workspaceId, agentId, userId, card, format, locale }: SignedCoworkerCard, now = Date.now()): string {
    return signExpiringQuery({ w: String(workspaceId), a: agentId, u: userId, card, format, ...(locale ? { l: locale } : {}) }, LINK_LIFE_MS, now)
}

export function readSignedCoworkerCard(search: URLSearchParams, now = Date.now()): SignedCoworkerCard | null {
    const signed = readExpiringQuery(search, ['w', 'a', 'u', 'card', 'format', 'l'], now)
    const workspaceId = Number(signed?.w)
    if (!signed?.w || !Number.isInteger(workspaceId) || !signed.a || !signed.u || !isCoworkerShareCard(signed.card) || !isCoworkerShareFormat(signed.format)) return null
    return { workspaceId, agentId: signed.a, userId: signed.u, card: signed.card, format: signed.format, locale: matchLocale(signed.l) }
}

// One card of a coworker as a picture to post, drawn by the screenshot service.
export async function coworkerCardResponse(req: Request, card: SignedCoworkerCard): Promise<Response> {
    const capture = await capturePage(`/render/coworker-share?${signedCoworkerCardQuery(card)}`, { requestUrl: req.url, ...COWORKER_CARD_SIZE[card.format], scale: CARD_SCALE, format: 'png', fresh: true })
    return new Response(new Uint8Array(capture.body), {
        headers: {
            'Content-Type': capture.contentType,
            'Content-Disposition': `attachment; filename="coworker-${card.card}-${card.format}.png"`,
            'Cache-Control': 'private, no-store',
        },
    })
}
