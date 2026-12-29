import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { readYearCard } from '@/app/api/_services/account-year.service'
import { YearShareCard } from '@/components/account/YearCard'
import { BrandProvider } from '@/components/brand/BrandProvider'
import { OgReadyMarker } from '@/components/og/OgReadyMarker'
import { readSignedYearCard } from '@/lib/account/year-card'
import { workspaceBrand } from '@/lib/brand/workspace'
import type { RenderSearch } from '@/lib/og/render-search'
import { OG_HEIGHT, OG_WIDTH } from '@/lib/og/size'

// Rendering surface for the screenshot service: a person's card of the year at the size of a link
// preview, opened by a short lived signed query.
export const metadata: Metadata = {
    title: 'Year card render',
    robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

export default async function YearCardRenderPage({ searchParams }: { searchParams: Promise<RenderSearch> }) {
    const search = await searchParams
    const params = new URLSearchParams(Object.entries(search).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])))
    const signed = readSignedYearCard(params)
    const card = signed && (await readYearCard(signed))
    if (!signed || !card) notFound()

    return (
        <main className="overflow-hidden bg-black" style={{ width: OG_WIDTH, height: OG_HEIGHT }}>
            {/* The dev overlay renders in the corner of the viewport, so it lands inside the capture. */}
            <style>{'nextjs-portal{display:none}'}</style>
            <BrandProvider brand={await workspaceBrand(signed.workspaceId)}>
                <YearShareCard person={card.person} year={card.year} label={card.label} topPercent={null} host={card.host} className="size-full rounded-none shadow-none" />
            </BrandProvider>
            <OgReadyMarker />
        </main>
    )
}
