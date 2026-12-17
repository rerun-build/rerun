import { WORKSPACE_GROUP, type AnalyticsEventMap, type EventName, type OnboardingProfile } from '@rerun/analytics'
import PostHog from 'posthog-react-native'

import { environment } from '@/config/environment'
import { clientPlatform } from '@/lib/client-platform'
import { POSTHOG_TOKEN } from '@rerun/cloud-mobile/environments'

// The client refuses an empty key; a build without a project gets this one, and is disabled.
const UNSET_TOKEN = 'phc_unset'

// A production build reports; staging and development runs stay out of the product numbers unless
// EXPO_PUBLIC_POSTHOG=1 asks for it, to check an event by hand.
const enabled = Boolean(POSTHOG_TOKEN) && (environment.name === 'production' || process.env.EXPO_PUBLIC_POSTHOG === '1')

const SUPER_PROPERTIES = { platform: clientPlatform, app_environment: environment.name }

// A JS error the app does not catch is fatal on iOS, and the crash report Apple keeps holds only the
// native stack: the message reaches PostHog this way.
export const posthog = new PostHog(POSTHOG_TOKEN || UNSET_TOKEN, {
    host: 'https://eu.i.posthog.com',
    disabled: !enabled,
    captureAppLifecycleEvents: true,
    errorTracking: { autocapture: { uncaughtExceptions: true, unhandledRejections: true } },
    // No replay: on iOS it takes a full screenshot on the main thread up to once a second, a 20 to 50 ms
    // freeze each time, whatever the project's settings ask (RER-982).
    enableSessionReplay: false,
})
posthog.register(SUPER_PROPERTIES)

// `set` lands on the person, as the web's `track` does.
export function track<E extends EventName>(event: E, properties: AnalyticsEventMap[E], options?: { set?: OnboardingProfile }) {
    posthog.capture(event, { ...(properties as Record<string, string | number | boolean | null>), ...(options?.set && { $set: options.set }) })
}

// Same distinct id as the web, the account's email, a phone-born account's placeholder included. A
// person met on a staging or development build is flagged for the internal cohort of PostHog; a
// production build never writes the flag, so one set by hand stays.
export function identifyPerson(email: string) {
    const internal = environment.name !== 'production'
    posthog.identify(email, { $set: { email, ...(internal && { $internal_or_test_user: true }) } })
}

// The group is the web's and the server's: PostHog counts a workspace's events across all three.
export function registerWorkspace(workspaceId: number) {
    posthog.register({ workspace_id: workspaceId })
    joinWorkspaceGroup(workspaceId)
}

// Every event after this carries the workspace as its PostHog group; `properties` land on the group.
export function joinWorkspaceGroup(workspaceId: number, properties?: OnboardingProfile) {
    if (properties) posthog.group(WORKSPACE_GROUP, String(workspaceId), properties)
    else posthog.group(WORKSPACE_GROUP, String(workspaceId))
}

// The queue goes out first: reset empties it, and a sign-out right after a sign-in would lose the
// events of the sign-in.
export async function forgetPerson() {
    await posthog.flush()
    posthog.reset()
    posthog.register(SUPER_PROPERTIES)
}
