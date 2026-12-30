import type { TriggerFireOutcome } from '@/lib/engine/client'
import { emitCoworkerEvent } from '@/lib/webhooks/hub-events'
import { conversationUrl } from '@/lib/webhooks/payload'

type Received = { workspaceId: number; engineAgentId: string; slug: string; method: string; bodyBytes: number; outcome: Extract<TriggerFireOutcome, { fired: true }> }

// Told once fired: the engine verified the token, so the call really reached the trigger.
export async function emitTriggerReceived({ workspaceId, engineAgentId, slug, method, bodyBytes, outcome: { runId, sessionId } }: Received): Promise<void> {
    await emitCoworkerEvent(
        { workspaceId, engineAgentId },
        {
            type: 'trigger.received',
            dedupKey: `trig:${runId}`,
            data: (origin, rowId) => ({ trigger: { slug, method, body_bytes: bodyBytes, run_id: runId, conversation_id: sessionId ?? null, url: sessionId ? conversationUrl(origin, rowId, sessionId) : null } }),
        },
    )
}
