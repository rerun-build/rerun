import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { readCoworkerCardStats, readSharedCoworker } from '@/app/api/_services/coworker-share.service'
import { BrandProvider } from '@/components/brand/BrandProvider'
import { CoworkerShareCard } from '@/components/coworker-share/CoworkerShareCard'
import { CoworkerSharePreview } from '@/components/coworker-share/CoworkerSharePreview'
import { LocaleMessages } from '@/components/i18n/LocaleMessages'
import { OgReadyMarker } from '@/components/og/OgReadyMarker'
import { workspaceBrand } from '@/lib/brand/workspace'
import { COWORKER_CARD_SIZE, COWORKER_OG_SIZE, isCoworkerShareCard, isCoworkerShareFormat, readSignedCoworkerCard } from '@/lib/coworker-share/card'
import type { CoworkerShareStats } from '@/lib/coworker-share/stats'
import type { CoworkerShareCardId, CoworkerShareFormat } from '@rerun/contracts'
import type { Locale } from '@rerun/i18n'

// Rendering surface for the screenshot service: one card of a coworker at its exact size, or the link
// preview of its public page. A public page is read by its slug; a card not public yet, by a short
// lived signed query.
export const metadata: Metadata = {
    title: 'Coworker card render',
    robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

type Search = { [key: string]: string | string[] | undefined }
type Drawn = { workspaceId: number; stats: CoworkerShareStats; card: CoworkerShareCardId; format: CoworkerShareFormat | 'og'; locale: Locale | null }

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

async function drawnOf(search: Search): Promise<Drawn | null> {
    const slug = first(search.slug)
    const format = first(search.format)
    if (slug) {
        const shared = await readSharedCoworker(slug)
        const card = first(search.card) ?? 'portrait'
        if (!shared || !isCoworkerShareCard(card) || !(format === 'og' || isCoworkerShareFormat(format))) return null
        return { workspaceId: shared.workspaceId, stats: shared.stats, card, format, locale: null }
    }
    const params = new URLSearchParams(Object.entries(search).flatMap(([key, value]) => (first(value) === undefined ? [] : [[key, first(value)!]])))
    const signed = readSignedCoworkerCard(params)
    if (!signed) return null
    const stats = await readCoworkerCardStats(signed.workspaceId, signed.agentId, signed.userId)
    return stats && { workspaceId: signed.workspaceId, stats, card: signed.card, format: signed.format, locale: signed.locale }
}

export default async function CoworkerShareRenderPage({ searchParams }: { searchParams: Promise<Search> }) {
    const drawn = await drawnOf(await searchParams)
    if (!drawn) notFound()
    const brand = await workspaceBrand(drawn.workspaceId)
    const size = drawn.format === 'og' ? COWORKER_OG_SIZE : COWORKER_CARD_SIZE[drawn.format]
    const picture = drawn.format === 'og' ? <CoworkerSharePreview stats={drawn.stats} /> : <CoworkerShareCard card={drawn.card} stats={drawn.stats} format={drawn.format} className="size-full" />

    return (
        <main className="overflow-hidden" style={size}>
            {/* The dev overlay renders in the corner of the viewport, so it lands inside the capture. */}
            <style>{'nextjs-portal{display:none}'}</style>
            <BrandProvider brand={brand}>{drawn.locale ? <LocaleMessages locale={drawn.locale} route="coworkerShare">{picture}</LocaleMessages> : picture}</BrandProvider>
            <OgReadyMarker />
        </main>
    )
}
