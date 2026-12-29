'use client'

import { ANALYTICS_CONFIGURED, isAnalyticsSurface, startAppAnalytics, stopAppAnalytics } from '@/lib/analytics'
import { CookieBanner } from '@rerun/ui/consent'
import { useEffect, useState } from 'react'

// The surface is decided in an effect: `isAnalyticsSurface` reads the current host, which does not
// exist on server render. The policy and the ads are the page's brand's: Rerun's on its own pages, the
// organization's privacy page and no ads under an organization's.
export function CookieConsent({ policyHref, ads }: { policyHref: string | null; ads: boolean }) {
    const [surface, setSurface] = useState(false)

    useEffect(() => setSurface(isAnalyticsSurface()), [])

    if (!surface || !ANALYTICS_CONFIGURED) return null

    return <CookieBanner policyHref={policyHref} ads={ads} onGrant={startAppAnalytics} onRevoke={stopAppAnalytics} />
}
