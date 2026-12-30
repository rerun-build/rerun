import { after } from 'next/server'
import { RERUN_BUDGET_ERROR_CODE } from '@rerun/contracts'

import { transcriptionModelOf } from '@/lib/ai/transcribe'
import { forwardMeetingTranscription, readMeetingTranscriptionRequest } from '@/lib/meetings/transcription'
import { bearerToken } from '@/lib/secure-compare'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { MICROS_PER_USD } from '@/ee/lib/billing/plans'
import { notifyBudgetExhausted } from '@/ee/services/budgetNotification.service'
import { ensureCurrentPeriod, getWorkspaceBudgetByEngineKey, hasRemainingBudget, RERUN_CREDIT_PAUSED_ERROR, recordRerunUsage } from '@/ee/services/rerunBudget.service'

// What a coworker in a call hears, transcribed on the hub's own OpenRouter key and billed on the
// workspace's Rerun credit, at what OpenRouter charged for it.
export async function POST(req: Request): Promise<Response> {
    const token = bearerToken(req)
    const resolved = token ? await getWorkspaceBudgetByEngineKey(token) : null
    if (!resolved) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    if (resolved.closed) return Response.json({ error: RERUN_BUDGET_ERROR_CODE }, { status: 402 })

    const key = process.env.OPENROUTER_API_KEY
    if (!key) return Response.json({ error: 'transcription_not_configured' }, { status: 503 })
    if (resolved.paused) return Response.json({ error: RERUN_CREDIT_PAUSED_ERROR }, { status: 402 })
    const budget = await ensureCurrentPeriod(resolved)
    if (!hasRemainingBudget(budget)) {
        after(() => notifyBudgetExhausted(budget.workspaceId))
        return Response.json({ error: RERUN_BUDGET_ERROR_CODE }, { status: 402 })
    }

    const request = await readMeetingTranscriptionRequest(req)
    if (!request) return Response.json({ error: 'Invalid request' }, { status: 400 })
    const region = await workspaceAiRegion(budget.workspaceId)
    const { response, costUsd } = await forwardMeetingTranscription(key, request, region, req.signal)
    if (costUsd !== null) {
        // The bot of the call names its coworker in the URL the engine gave it.
        const engineAgentId = new URL(req.url).searchParams.get('agent')
        after(() =>
            recordRerunUsage({ workspaceId: budget.workspaceId, engineAgentId, model: transcriptionModelOf(region), tier: null, inputTokens: 0, outputTokens: 0, costMicros: Math.round(costUsd * MICROS_PER_USD) }).catch(err =>
                console.error('[meetings] transcription usage not recorded', { workspaceId: budget.workspaceId, err }),
            ),
        )
    }
    return response
}
