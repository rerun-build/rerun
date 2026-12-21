import 'server-only'

import { timingSafeEqual } from 'node:crypto'

import { readExpiringQuery, signExpiringQuery, signImageQuery } from '@/lib/og/image-signature'

const LINK_LIFE_MS = 5 * 60_000

export type SignedYearCard = { workspaceId: number; userId: string }

// The render page draws the year of one person, which nothing public holds: only a short lived query
// our server signed opens it.
export function signedYearCardQuery({ workspaceId, userId }: SignedYearCard, now = Date.now()): string {
    return signExpiringQuery({ w: String(workspaceId), u: userId }, LINK_LIFE_MS, now)
}

export function readSignedYearCard(search: URLSearchParams, now = Date.now()): SignedYearCard | null {
    const signed = readExpiringQuery(search, ['w', 'u'], now)
    const workspaceId = Number(signed?.w)
    if (!signed?.w || !Number.isInteger(workspaceId) || !signed.u) return null
    return { workspaceId, userId: signed.u }
}

const CARD_SIGNATURE_LENGTH = 16

// A referral code is a first name, easy to guess: the card of the year shows in a link's preview only
// when the link carries this mark, which only the copy and the posts of the card itself add.
export function referralCardSignature(code: string): string {
    return signImageQuery(`referral-card:${code}`).slice(0, CARD_SIGNATURE_LENGTH)
}

export function referralCardSigned(code: string, signature: string | null): boolean {
    if (signature?.length !== CARD_SIGNATURE_LENGTH) return false
    return timingSafeEqual(Buffer.from(signature), Buffer.from(referralCardSignature(code)))
}
