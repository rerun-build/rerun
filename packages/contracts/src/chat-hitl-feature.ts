import { z } from 'zod'

import { joinLines } from './chat-hitl-computer.js'

// Something Rerun cannot do yet, or a bug of Rerun itself, drafted by the coworker for the Rerun
// team. Nothing leaves before the person sends it, after editing it if they want.
export type FeatureRequestKind = 'feature' | 'bug' | 'improvement'

export const FEATURE_REQUEST_KINDS = ['feature', 'bug', 'improvement'] as const satisfies readonly FeatureRequestKind[]

// What the hub accepts once the person has edited the draft: the card's fields stop there too.
export const FEATURE_REQUEST_LIMITS = { title: 200, description: 5_000, workaround: 1_000 } as const

// What a card sends, from the web or the app. The conversation it came from is named apart: `scope`
// says whether it is a coworker's session or one of the Chief of Staff's.
export const featureRequestSendSchema = z.object({
    scope: z.enum(['agent', 'foreman']).default('agent'),
    toolCallId: z.string().min(1).max(200),
    kind: z.enum(FEATURE_REQUEST_KINDS),
    title: z.string().trim().min(1).max(FEATURE_REQUEST_LIMITS.title),
    description: z.string().trim().max(FEATURE_REQUEST_LIMITS.description),
    workaround: z.string().trim().max(FEATURE_REQUEST_LIMITS.workaround).optional(),
})

// `workaround`: what the person can already do today, when there is a way around the gap.
export type FeatureRequestDraft = { kind: FeatureRequestKind; title: string; description: string; workaround?: string }

const isFeatureRequestKind = (value: unknown): value is FeatureRequestKind => FEATURE_REQUEST_KINDS.includes(value as FeatureRequestKind)

const oneLine = (value: string): string => joinLines(value).trim()

export function pendingFeatureRequest(input: Record<string, unknown>): FeatureRequestDraft {
    const workaround = typeof input.workaround === 'string' ? input.workaround.trim() : ''
    return {
        kind: isFeatureRequestKind(input.kind) ? input.kind : 'feature',
        title: typeof input.title === 'string' ? oneLine(input.title) : '',
        description: typeof input.description === 'string' ? input.description.trim() : '',
        ...(workaround ? { workaround } : {}),
    }
}

export type SentFeatureRequest = Pick<FeatureRequestDraft, 'kind' | 'title' | 'description'>

const FEATURE_REQUEST_SENT_NEXT = 'The Rerun team has it now. Say so in one line, offer what can be done meanwhile if anything, and do not offer this request again in this conversation.'

// The text as it left, edited or not, so the coworker knows what the team received.
export function serializeFeatureRequestSent({ kind, title, description }: SentFeatureRequest): string {
    const body = description.trim()
    return `Sent to the Rerun team (${kind}): **${oneLine(title)}**${body ? `\n\n${body}` : ''}\n\n${FEATURE_REQUEST_SENT_NEXT}`
}

const FEATURE_REQUEST_RESULT = /^Sent to the Rerun team \((feature|bug|improvement)\): \*\*([^\n]+)\*\*(?:\n\n([\s\S]*?))?\n\nThe Rerun team has it now\./

export function parseFeatureRequestSent(text: string): SentFeatureRequest | null {
    const match = FEATURE_REQUEST_RESULT.exec(text.trim())
    if (!match) return null
    const [, kind, title, description] = match
    return { kind: kind as FeatureRequestKind, title, description: description ?? '' }
}
