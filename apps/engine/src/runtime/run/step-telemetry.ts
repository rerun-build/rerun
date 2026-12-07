import { insertRunStep, insertToolCall } from '../../db/repos/telemetry.js'
import { newId, nowIso } from '../../lib/ids.js'

function safeJson(value: unknown): string | null {
    if (value === undefined) return null
    try {
        return JSON.stringify(value)
    } catch {
        return null
    }
}

type StepLike = {
    finishReason?: string
    text?: string
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number; reasoningTokens?: number; cachedInputTokens?: number; inputTokenDetails?: { cacheWriteTokens?: number } }
    providerMetadata?: unknown
    toolCalls?: Array<{ toolCallId?: string; toolName: string; input?: unknown }>
    toolResults?: Array<{ toolCallId?: string; output?: unknown }>
}

type StepTelemetry = { agentId: string; sessionId: string; runId: string; provider: string; model: string; stepNumber: number; durationMs: number; costMicros: number | null }

export async function recordStepTelemetry({ agentId, sessionId, runId, provider, model, stepNumber, durationMs, costMicros }: StepTelemetry, step: StepLike): Promise<void> {
    const calls = step.toolCalls ?? []
    const results = step.toolResults ?? []
    await insertRunStep(agentId, {
        id: newId(),
        runId,
        agentId,
        sessionId,
        stepNumber,
        provider,
        model,
        finishReason: step.finishReason ?? null,
        inputTokens: step.usage?.inputTokens ?? null,
        outputTokens: step.usage?.outputTokens ?? null,
        cachedInputTokens: step.usage?.cachedInputTokens ?? null,
        reasoningTokens: step.usage?.reasoningTokens ?? null,
        totalTokens: step.usage?.totalTokens ?? null,
        cacheWriteTokens: step.usage?.inputTokenDetails?.cacheWriteTokens ?? null,
        costMicros,
        toolCallCount: calls.length,
        textLength: step.text?.length ?? 0,
        durationMs,
        createdAt: nowIso(),
    })
    for (const call of calls) {
        const result = results.find(r => r.toolCallId === call.toolCallId)
        await insertToolCall(agentId, {
            id: newId(),
            runId,
            agentId,
            sessionId,
            stepNumber,
            toolCallId: call.toolCallId ?? null,
            toolName: call.toolName,
            inputJson: safeJson(call.input),
            resultJson: result ? safeJson(result.output) : null,
            isError: result ? 0 : 1,
            durationMs: null,
            createdAt: nowIso(),
        })
    }
}
