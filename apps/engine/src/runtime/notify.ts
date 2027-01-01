import { errorMessage, sleep, type MessageAuthor } from '@rerun/contracts'
import { nowIso } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { withRetry } from '../lib/retry.js'
import { HUB_ROUTES, hubFetch, hubLinked } from './hub-fetch.js'

export type NotificationKind = 'info' | 'question' | 'approval' | 'connector' | 'done' | 'error'

// `agent.schedule.created`, `agent.trigger.created` and `box.connection.connected` carry no message
// for anyone: they tell the hub an automation now exists, or a step of the workspace's
// getting-started checklist just happened on the box. `box.connection.connected` puts the provider
// of the account in `message`: the hub releases the conversations a refusal of that provider
// stopped. `box.connection.signed_out` puts there the provider of an account it signed out while a
// backup serves its runs, once per sign-out, so the owner still hears it must sign in again.
// `box.connection.sign_in_ending` names in `metadata.connectionId` one whose sign-in is in its last days.
// `box.vault.signed_out` tells it a Vault item's token can no longer be refreshed, so the Vault shows
// the item to reconnect. `agent.run.started`, `agent.schedule.skipped` and
// `agent.brain.proposed` are news for nobody in the app either: the hub only passes them on to the
// workspace's outgoing webhooks. `agent.session.written`: something was added to a conversation with no run
// behind it, so the apps showing it read it again.
export type NotificationEvent =
    | 'agent.notification'
    | 'agent.message.completed'
    | 'agent.schedule.completed'
    | 'agent.trigger.completed'
    | 'agent.session.created'
    | 'agent.session.written'
    | 'agent.schedule.created'
    | 'agent.trigger.created'
    | 'box.connection.connected'
    | 'box.connection.signed_out'
    | 'box.connection.sign_in_ending'
    | 'box.vault.signed_out'
    | 'agent.run.started'
    | 'agent.schedule.skipped'
    | 'agent.brain.proposed'

export type NotificationPayload = {
    event: NotificationEvent
    kind: NotificationKind
    // `null` for a box-wide event, which belongs to no agent.
    agentId: string | null
    sessionId: string | null
    runId: string | null
    message: string
    metadata: Record<string, unknown> | null
    title: string | null
    source: string | null
    originAgentId: string | null
    // The conversation of the caller a call came from: the hub names the called thread after it.
    originSessionId?: string
    timestamp: string
}

export type NotificationInput = {
    event?: NotificationEvent
    kind: NotificationKind
    agentId: string | null
    sessionId?: string | null
    runId?: string | null
    message: string
    metadata?: Record<string, unknown> | null
    title?: string | null
    source?: string | null
    originAgentId?: string | null
    originSessionId?: string | null
}

// The member whose chat message started the run, so the hub can route the event to them.
export function authorMetadata(author: MessageAuthor | undefined): { authorId?: string } {
    return author ? { authorId: author.id } : {}
}

const TIMEOUT_MS = 5000

// Longer than a restart of the hub (two containers killed one after the other took 15 minutes on
// 22/12/2026, RER-1630). The hub knows a resend by its timestamp and records it once.
export const HUB_RESEND_DELAYS_MS = [30_000, 120_000, 300_000, 600_000]

// `superseded`: true once a later run of the conversation started, what was sent no longer its last word.
export type NotificationRetry = { delaysMs: readonly number[]; superseded?: () => Promise<boolean> }

// `pending`: the first try got no answer, and the same notification is being sent again in the background.
type Delivery = { delivered: boolean; reason?: string; pending?: true }
type Attempt = Delivery & { worthRetrying: boolean }

const SUPERSEDED = 'superseded'

async function post(payload: NotificationPayload): Promise<Attempt> {
    try {
        const res = await hubFetch(HUB_ROUTES.engineWebhook, { method: 'POST', body: JSON.stringify(payload) }, { timeoutMs: TIMEOUT_MS })
        if (!res) return { delivered: false, reason: 'webhook not configured', worthRetrying: false }
        if (!res.ok) {
            logger.warn({ agent: payload.agentId, status: res.status }, 'notification delivery failed')
            return { delivered: false, reason: `status ${res.status}`, worthRetrying: res.status >= 500 || res.status === 429 }
        }
        return { delivered: true, worthRetrying: false }
    } catch (err) {
        logger.warn({ agent: payload.agentId, err }, 'notification delivery error')
        return { delivered: false, reason: errorMessage(err), worthRetrying: true }
    }
}

// The same payload, its timestamp included: the hub knows a resend of what it already recorded by it.
// A check that fails sends it anyway: an end twice beats an end lost.
async function resend(payload: NotificationPayload, { delaysMs, superseded }: NotificationRetry): Promise<void> {
    const [firstDelay, ...laterDelays] = delaysMs
    await sleep(firstDelay)
    const attempt = async (): Promise<Attempt> => ((await superseded?.().catch(() => false)) ? { delivered: false, reason: SUPERSEDED, worthRetrying: false } : post(payload))
    const last = await withRetry(attempt, { delaysMs: laterDelays, retryWhen: tried => !tried.delivered && tried.worthRetrying, retryOnError: () => false })
    if (last.reason === SUPERSEDED) logger.info({ agent: payload.agentId, run: payload.runId, event: payload.event }, 'notification superseded by a later run, not sent again')
    else if (!last.delivered) logger.warn({ agent: payload.agentId, run: payload.runId, event: payload.event, reason: last.reason }, 'notification never delivered')
}

// With `retry`, a delivery the hub may take later is sent again in the background: the caller only
// waits for the first try.
export async function sendNotification(input: NotificationInput, retry?: NotificationRetry): Promise<Delivery> {
    if (!hubLinked()) {
        logger.debug({ agent: input.agentId }, 'notification skipped: webhook not configured')
        return { delivered: false, reason: 'webhook not configured' }
    }

    const payload: NotificationPayload = {
        event: input.event ?? 'agent.notification',
        kind: input.kind,
        agentId: input.agentId,
        sessionId: input.sessionId ?? null,
        runId: input.runId ?? null,
        message: input.message,
        metadata: input.metadata ?? null,
        title: input.title ?? null,
        source: input.source ?? null,
        originAgentId: input.originAgentId ?? null,
        ...(input.originSessionId ? { originSessionId: input.originSessionId } : {}),
        timestamp: nowIso(),
    }

    const { worthRetrying, ...delivery } = await post(payload)
    if (!worthRetrying || !retry?.delaysMs.length) return delivery
    void resend(payload, retry)
    return { ...delivery, pending: true }
}
