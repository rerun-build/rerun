import { RERUN_BRAND } from '@rerun/contracts'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { AlertEmailHead } from '@/components/og/AlertEmailHead'
import { OgReadyMarker } from '@/components/og/OgReadyMarker'
import { workspaceBrand } from '@/lib/brand/workspace'
import { ALERT_HEAD_SIZE } from '@/lib/og/alert-head'
import { readAlertHeadRequest } from '@/lib/og/alert-head-image'
import { alertHeadSubject } from '@/lib/og/alert-head-subject'
import { renderSearchParams } from '@/lib/og/render-search'
import type { PageSearch } from '@/lib/search-params'

// Rendering surface for the screenshot service: the head of an alert email, at its exact size.
export const metadata: Metadata = {
    title: 'Alert head render',
    robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

export default async function AlertHeadRenderPage({ searchParams }: { searchParams: Promise<PageSearch> }) {
    // Checked here as well as on the capture route: this page is outside auth.
    const request = readAlertHeadRequest(renderSearchParams(await searchParams))
    if (!request) notFound()
    const drawn = await alertHeadSubject(request.subject)
    // No capture then: the email opens on the head drawn without a browser, which shows the state alone.
    if (!drawn) notFound()
    const brand = request.workspaceId === undefined ? RERUN_BRAND : await workspaceBrand(request.workspaceId)

    return (
        <main dir={request.dir} className="overflow-hidden bg-[#171717]" style={ALERT_HEAD_SIZE}>
            {/* The dev overlay renders in the corner of the viewport, so it lands inside the capture. */}
            <style>{'nextjs-portal{display:none}'}</style>
            <BrandProvider brand={brand}>
                <AlertEmailHead subject={drawn.subject} state={request.state} label={drawn.label} />
            </BrandProvider>
            <OgReadyMarker />
        </main>
    )
}
