import { ANALYTICS_OFF_ATTRIBUTE, COWORKER_DOCK_PATH, NOTCH_ISLAND_PATH, QUICK_ASK_PATH, SESSION_REPLAY_OFF_ATTRIBUTE, SESSION_REPLAY_WORKSPACE_ATTRIBUTE } from '@rerun/contracts'
import { startAnalytics, startEventAnalytics, startSessionReplay, stopAnalytics } from '@rerun/analytics/client'
import { RERUN_CLOUD } from '@rerun/cloud/edition'

import { isAdminEmail } from '@/lib/auth/admin-emails'
import { readTabWorkspace, readUrlWorkspace } from '@/lib/workspace/tab-workspace'

// The `/render/` and `/og/` routes are captured by a headless browser: no banner in the screenshots,
// no fake pageviews. `/desktop-view` is a coworker's screen in the iOS app, which has its own
// consent, `/terminal-view` a terminal there, and `/diagram-embed` and `/math-embed` a diagram or a formula the mobile app draws, one load each. An organization's pages are measured like Rerun's: its members' bugs are ours to fix. A
// page a coworker published is not: its visitors are its author's, the server marks it on <html>.
const NON_ANALYTICS_PREFIXES = ['/render/', '/og/', '/desktop-view', '/terminal-view', '/diagram-embed', '/math-embed']

// The desktop app's small windows around its main one load pages of the app: counted as pages, they
// made a third of the desktop's pageviews. They send their own events and errors only.
const EVENTS_ONLY_PATHS = [QUICK_ASK_PATH, COWORKER_DOCK_PATH, NOTCH_ISLAND_PATH]

function onPathStartingWith(prefixes: readonly string[]): boolean {
    return prefixes.some(prefix => window.location.pathname.startsWith(prefix))
}

// Without PostHog nothing is measured nor recorded: no analytics cookie to ask about, no screen recording
// to turn off.
export const ANALYTICS_CONFIGURED = RERUN_CLOUD || !!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN

export function isAnalyticsSurface(): boolean {
    if (typeof window === 'undefined') return false
    if (document.documentElement.hasAttribute(ANALYTICS_OFF_ATTRIBUTE)) return false
    return !onPathStartingWith(NON_ANALYTICS_PREFIXES) && !onPathStartingWith(EVENTS_ONLY_PATHS)
}

export function isEventsOnlySurface(): boolean {
    if (typeof window === 'undefined') return false
    if (document.documentElement.hasAttribute(ANALYTICS_OFF_ATTRIBUTE)) return false
    return onPathStartingWith(EVENTS_ONLY_PATHS)
}

// The flag PostHog's internal cohort reads, set only when it holds: a `false` would clear it on a
// person the team flagged by hand.
export function personProperties(email: string) {
    return { email, ...(isAdminEmail(email) && { $internal_or_test_user: true }) }
}

// What the server answered for the workspace it drew the page for (none when signed out).
export function drawnReplay(): { workspaceId: number | null; on: boolean } {
    const root = document.documentElement
    const workspaceId = Number(root.getAttribute(SESSION_REPLAY_WORKSPACE_ATTRIBUTE))
    return { workspaceId: workspaceId > 0 ? workspaceId : null, on: !root.hasAttribute(SESSION_REPLAY_OFF_ATTRIBUTE) }
}

// Read when PostHog starts: a workspace whose organization turned replays off keeps its events, never
// its screen. A tab pinned to another workspace than the page was drawn for waits for its own answer
// (`useSessionReplay`).
function startingReplay(): boolean {
    const drawn = drawnReplay()
    const tab = readUrlWorkspace() ?? readTabWorkspace()
    return drawn.on && (drawn.workspaceId === null || tab === null || tab === drawn.workspaceId)
}

function posthogRuntime() {
    return {
        // No token in dev: analytics is deliberately off there, but the `rr_*` cookies are still written,
        // which makes the funnel testable locally.
        token: process.env.NODE_ENV === 'development' ? undefined : process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN,
        // The recorder, heatmaps and dead clicks wait for the first gesture, or a few seconds after load:
        // they were two long tasks in front of the board's first clicks.
        lateExtensions: true,
        replay: startingReplay(),
    }
}

export function startAppAnalytics() {
    startAnalytics({
        ...posthogRuntime(),
        // A campaign may point straight at the app: without this flag its UTMs stayed in memory and never
        // reached account_created. First-write-wins, the landing keeps priority when both run.
        captureAttribution: true,
    })
}

export function startAppEventAnalytics() {
    startEventAnalytics(posthogRuntime())
}

// What remains after a refusal: replay alone, with no cookie, no localStorage and no identity.
export function startAppSessionReplay() {
    startSessionReplay(posthogRuntime())
}

export function stopAppAnalytics() {
    stopAnalytics(posthogRuntime())
}
