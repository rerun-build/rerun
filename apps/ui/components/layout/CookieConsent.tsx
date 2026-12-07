'use client'

import { RERUN_CLOUD } from '@rerun/cloud/edition'
import { isAnalyticsSurface, startAppAnalytics, stopAppAnalytics } from '@/lib/analytics'
import { landingUrl } from '@/lib/site'
import { CookieBanner } from '@rerun/ui/consent'
import { useEffect, useState } from 'react'

// The surface is decided in an effect: `isAnalyticsSurface` reads the current host, which does not
// exist on server render. The policy lives on the landing, not here.
export function CookieConsent() {
    const [surface, setSurface] = useState(false)

    useEffect(() => setSurface(isAnalyticsSurface()), [])

    // Without PostHog there is no analytics cookie to ask about.
    if (!surface || (!RERUN_CLOUD && !process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN)) return null

    return (
        <CookieBanner
            policyHref={landingUrl('/cookies')}
            ads={RERUN_CLOUD}
            onGrant={startAppAnalytics}
            onRevoke={stopAppAnalytics}
        />
    )
}
