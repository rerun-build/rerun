import { WHITE_LABEL_ATTRIBUTE } from '@rerun/contracts'
import { startAnalytics, startSessionReplay, stopAnalytics } from '@rerun/analytics/client'

// The `/render/` and `/og/` routes are captured by a headless browser: no banner in the screenshots,
// no fake pageviews. `/desktop-view` is a coworker's screen in the iOS app, which has its own
// consent. A white-label host is not measured either: its visitors are the organisation's, and the
// banner would quote Rerun's policy to them.
const NON_ANALYTICS_PREFIXES = ['/render/', '/og/', '/desktop-view']

export function isAnalyticsSurface(): boolean {
    if (typeof window === 'undefined') return false
    if (document.documentElement.hasAttribute(WHITE_LABEL_ATTRIBUTE)) return false
    return !NON_ANALYTICS_PREFIXES.some(prefix => window.location.pathname.startsWith(prefix))
}

const POSTHOG_RUNTIME = {
    // No token in dev: analytics is deliberately off there, but the `rr_*` cookies are still written,
    // which makes the funnel testable locally.
    token: process.env.NODE_ENV === 'development' ? undefined : process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN,
    // The recorder, heatmaps and dead clicks wait for the first gesture, or a few seconds after load:
    // they were two long tasks in front of the board's first clicks.
    lateExtensions: true,
}

export function startAppAnalytics() {
    startAnalytics({
        ...POSTHOG_RUNTIME,
        // A campaign may point straight at the app: without this flag its UTMs stayed in memory and never
        // reached account_created. First-write-wins, the landing keeps priority when both run.
        captureAttribution: true,
    })
}

// What remains after a refusal: replay alone, with no cookie, no localStorage and no identity.
export function startAppSessionReplay() {
    startSessionReplay(POSTHOG_RUNTIME)
}

export function stopAppAnalytics() {
    stopAnalytics(POSTHOG_RUNTIME)
}
