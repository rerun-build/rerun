'use client'

import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { isAnalyticsSurface, startAppAnalytics, stopAppAnalytics } from '@/lib/analytics'
import { CookieBanner } from '@rerun/ui/consent'
import { useEffect, useState } from 'react'

// The surface is decided in an effect: `isAnalyticsSurface` reads the current host, which does not
// exist on server render. The policy and the ads are the page's brand's: Rerun's on its own pages, the
// organization's privacy page and no ads under an organization's.
export function CookieConsent({ policyHref, ads }: { policyHref: string | null; ads: boolean }) {
    const [surface, setSurface] = useState(false)

    useEffect(() => setSurface(isAnalyticsSurface()), [])

    // Without PostHog there is no analytics cookie to ask about.
    if (!surface || (!RERUN_CLOUD && !process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN)) return null

    return <CookieBanner policyHref={policyHref} ads={ads} onGrant={startAppAnalytics} onRevoke={stopAppAnalytics} />
}
