// Deliberately not gated on cookie consent, unlike the client. Nothing here reads or writes the
// visitor's terminal (server to server towards eu.i.posthog.com), so article 5(3) ePrivacy does
// not apply, and `distinctId` is always an email or `expert:<id>`, never an identifier taken from
// a PostHog cookie: a visitor who refused can never be reconciled with one of these events. The
// events themselves stand on contract performance (`subscription_started`,
// `email_verification_completed`) or legitimate interest (the expert funnel). The privacy policy
// has to cover this server-side measurement.

import { createHash } from 'node:crypto'
import { PostHog } from 'posthog-node'
import { WORKSPACE_GROUP, type AnalyticsEventMap, type EventName } from './index'

let client: PostHog | null = null

function getClient(): PostHog | null {
    const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
    if (!token) return null
    if (!client) {
        client = new PostHog(token, {
            host: 'https://eu.i.posthog.com',
            flushAt: 1,
            flushInterval: 0,
        })
    }
    return client
}

export function deterministicUuid(seed: string): string {
    const hash = createHash('sha1').update(seed).digest('hex')
    const bytes = hash.slice(0, 32).split('')
    bytes[12] = '5'
    bytes[16] = ((parseInt(bytes[16], 16) & 0x3) | 0x8).toString(16)
    const hex = bytes.join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

// Where a server failure happened: the route, its method, a workspace id. Never a request body, a
// header or a query string, which can carry a token.
export type ServerExceptionContext = Record<string, string | number | boolean | null | undefined>

// Sent without a person: a failure is the server's, and must not create or merge a PostHog profile.
// Off in development, like the browser's analytics (`apps/ui/lib/analytics.ts`). Never rejects: it
// runs from error handlers, where a second failure would only hide the first. posthog-node reads the
// stack and sends the event in the background (`flushAt: 1`): there is nothing to flush here yet.
export async function captureServerException(error: unknown, context: ServerExceptionContext = {}): Promise<void> {
    if (process.env.NODE_ENV === 'development') return
    const ph = getClient()
    if (!ph) return
    try {
        ph.captureException(error, undefined, { ...context, $process_person_profile: false })
    } catch (sendError) {
        console.warn('[posthog] server exception not sent', sendError)
    }
}

function workspaceOf(properties: object, workspaceId: number | undefined): number | undefined {
    if (workspaceId !== undefined) return workspaceId
    const fromProperties = (properties as { workspace_id?: unknown }).workspace_id
    return typeof fromProperties === 'number' ? fromProperties : undefined
}

// The `workspace` group is what lets PostHog count per workspace rather than per person: taken from
// `workspaceId`, or from the event's own `workspace_id`. `anonymous`: an event of the workspace with
// no person behind it, which makes no person profile out of its distinct id. `set` lands on the person,
// `setWorkspace` on the workspace group, each beside what they already hold.
export async function captureServer<E extends EventName>(
    distinctId: string,
    event: E,
    properties: AnalyticsEventMap[E],
    opts?: { uuid?: string; timestamp?: Date; workspaceId?: number; anonymous?: boolean; set?: Record<string, unknown>; setWorkspace?: Record<string, unknown> },
) {
    const ph = getClient()
    if (!ph) return
    const workspaceId = workspaceOf(properties, opts?.workspaceId)
    ph.capture({
        distinctId,
        event,
        properties: { ...properties, ...(opts?.anonymous && { $process_person_profile: false }), ...(opts?.set && { $set: opts.set }) },
        uuid: opts?.uuid,
        timestamp: opts?.timestamp,
        ...(workspaceId !== undefined && { groups: { [WORKSPACE_GROUP]: String(workspaceId) } }),
    })
    if (opts?.setWorkspace && workspaceId !== undefined) {
        ph.groupIdentify({ groupType: WORKSPACE_GROUP, groupKey: String(workspaceId), properties: opts.setWorkspace })
    }
    await ph.flush()
}
