// Outgoing webhooks: the events a workspace can have Rerun POST to its own URL. The ids are a public
// protocol read by other people's servers, so an event is added, never renamed nor removed.
import type { AuditSource } from './audit.js'
import type { HitlKind, HitlReply } from './chat-hitl.js'

export const WEBHOOK_EVENT_GROUPS = [
    { id: 'run', events: ['run.started', 'run.completed', 'run.failed', 'run.cancelled', 'run.skipped'] },
    { id: 'message', events: ['conversation.created', 'message.created', 'mention.created'] },
    { id: 'approval', events: ['approval.requested', 'approval.approved', 'approval.refused'] },
    { id: 'question', events: ['question.asked', 'question.answered'] },
    { id: 'access', events: ['credential.requested', 'credential.provided', 'connection.requested', 'connection.connected', 'connection.expired'] },
    { id: 'spend', events: ['spend.requested', 'spend.answered', 'credit.low', 'credit.exhausted'] },
    { id: 'computer', events: ['takeover.requested', 'takeover.ended'] },
    { id: 'skill', events: ['skill_proposal.created', 'skill_proposal.accepted', 'skill_proposal.dismissed'] },
    { id: 'brain', events: ['brain_proposal.created', 'brain_proposal.accepted', 'brain_proposal.dismissed', 'published.created'] },
    { id: 'routine', events: ['schedule.fired', 'trigger.received'] },
    { id: 'coworker', events: ['coworker.created', 'coworker.updated', 'coworker.paused', 'coworker.resumed', 'coworker.deleted'] },
    { id: 'workspace', events: ['member.joined', 'member.removed', 'machine.alert', 'machine.recovered', 'member.roleChanged'] },
] as const

export type WebhookEventGroupId = (typeof WEBHOOK_EVENT_GROUPS)[number]['id']

export type WebhookEventType = (typeof WEBHOOK_EVENT_GROUPS)[number]['events'][number]

export const WEBHOOK_EVENT_TYPES: readonly WebhookEventType[] = WEBHOOK_EVENT_GROUPS.flatMap(group => group.events)

// Told only to the webhooks of an organization, about the workspaces its API provisions: a workspace's
// own endpoints never list them.
export const ORGANIZATION_WEBHOOK_EVENTS = ['workspace.ready', 'workspace.setup_failed'] as const

export type OrganizationWebhookEventType = (typeof ORGANIZATION_WEBHOOK_EVENTS)[number]

export type AnyWebhookEventType = WebhookEventType | OrganizationWebhookEventType

// What an organization's endpoint may listen to: its own events and every event of its workspaces.
export function isOrganizationWebhookEventType(value: string): value is AnyWebhookEventType {
    return isWebhookEventType(value) || (ORGANIZATION_WEBHOOK_EVENTS as readonly string[]).includes(value)
}

// Sent by "Send a test" whatever the endpoint listens to, so it stays out of the catalog.
export const WEBHOOK_TEST_EVENT = 'webhook.test'

export function isWebhookEventType(value: string): value is WebhookEventType {
    return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value)
}

// Minutes waited before each new attempt: five attempts over about two hours.
export const WEBHOOK_RETRY_MINUTES = [1, 5, 30, 90] as const

export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_MINUTES.length + 1

export const WEBHOOK_TIMEOUT_MS = 10_000

export const WEBHOOK_MAX_ENDPOINTS = 20

export const WEBHOOK_LOG_RETENTION_DAYS = 30

export const WEBHOOK_SECRET_PREFIX = 'whsec_'

export const WEBHOOK_SIGNATURE_HEADER = 'Rerun-Signature'

export const WEBHOOK_EVENT_HEADER = 'Rerun-Event'

export const WEBHOOK_DELIVERY_HEADER = 'Rerun-Delivery'

export type WebhookDeliveryStatus = 'pending' | 'retrying' | 'delivered' | 'failed'

// What every POST carries: the event, who it is about, then one object named after its family
// (`run`, `request`, `coworker`…) with the details of that event.
export type WebhookEnvelope = {
    id: string
    type: AnyWebhookEventType | typeof WEBHOOK_TEST_EVENT
    created_at: string
    workspace: { id: string; name: string }
    coworker: { id: string; name: string } | null
} & Record<string, unknown>

const REQUESTED_BY_KIND: Partial<Record<HitlKind, WebhookEventType>> = {
    question: 'question.asked',
    approval: 'approval.requested',
    computer: 'approval.requested',
    secret: 'credential.requested',
    service: 'connection.requested',
    mcp: 'connection.requested',
    spend: 'spend.requested',
    takeover: 'takeover.requested',
}

export function webhookEventOfRequest(kind: HitlKind): WebhookEventType | null {
    return REQUESTED_BY_KIND[kind] ?? null
}

// How an answer was given, in `answer.source`: where the audit log says a card's button was pressed,
// or `chat` for a text in the shape of an answer that no card's button sent (typed, pasted, or an app
// older than the button naming its card). Kept apart from the audit's sources, which the engine checks.
export type WebhookAnswerSource = AuditSource | 'chat'

// The event a person's answer to a pending request stands for. Closing a block without answering
// counts for a question (the run goes on without it) and a takeover (the computer is handed back);
// a refused login or app setup is no answer at all. An app or an MCP server is told connected by the
// sign-in or the install itself, which names it: the card's reply would say it a second time.
export function webhookEventOfReply(reply: HitlReply): WebhookEventType | null {
    switch (reply.kind) {
        case 'question':
            return 'question.answered'
        case 'approval':
            return reply.decisions.some(decision => decision.decision === 'declined') ? 'approval.refused' : 'approval.approved'
        case 'computer':
            return reply.decision === 'declined' ? 'approval.refused' : 'approval.approved'
        case 'secret':
            return reply.entries.some(entry => entry.provided) ? 'credential.provided' : null
        case 'spend':
            return 'spend.answered'
        case 'takeover':
            return 'takeover.ended'
        case 'cancelled':
            if (reply.of === 'question') return 'question.answered'
            if (reply.of === 'takeover') return 'takeover.ended'
            return null
        case 'service':
        case 'mcp':
        case 'computerLink':
        case 'feature':
        case 'health':
            return null
    }
}
