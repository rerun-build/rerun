import { PROVIDER_LABELS, RERUN_BRAND } from '@rerun/contracts'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { AlertEmailHead, type AlertHeadSubject } from '@/components/og/AlertEmailHead'
import { OgReadyMarker } from '@/components/og/OgReadyMarker'
import { workspaceBrand } from '@/lib/brand/workspace'
import { ALERT_HEAD_SIZE } from '@/lib/og/alert-head'
import { readAlertHeadRequest, type AlertHeadRequest } from '@/lib/og/alert-head-image'
import { renderSearchParams } from '@/lib/og/render-search'
import type { PageSearch } from '@/lib/search-params'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// Rendering surface for the screenshot service: the head of an alert email, at its exact size.
export const metadata: Metadata = {
    title: 'Alert head render',
    robots: { index: false, follow: false },
}

export const dynamic = 'force-dynamic'

// An app the catalogue does not know draws nothing: the capture fails and the email keeps its stripe. One
// it does not list (a paid app before its launch) is still the app the alert is about.
async function subjectOf({ subject }: AlertHeadRequest): Promise<{ subject: AlertHeadSubject; label: string } | null> {
    if (!subject) return { subject: { kind: 'state' }, label: '' }
    if ('provider' in subject) return { subject: { kind: 'provider', provider: subject.provider }, label: PROVIDER_LABELS[subject.provider] }
    const { data: app } = await selectMaybeSingle(createServiceRoleClient(), 'services', ['name', 'icon', 'category'] as const, { slug: subject.app })
    return app ? { subject: { kind: 'app', icon: app.icon, category: app.category ?? '' }, label: app.name } : null
}

export default async function AlertHeadRenderPage({ searchParams }: { searchParams: Promise<PageSearch> }) {
    // Checked here as well as on the capture route: this page is outside auth.
    const request = readAlertHeadRequest(renderSearchParams(await searchParams))
    if (!request) notFound()
    const drawn = await subjectOf(request)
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
