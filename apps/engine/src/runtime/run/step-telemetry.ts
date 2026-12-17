import type { LanguageModelMiddleware } from 'ai'
import type { Provider } from '@rerun/contracts'
import { CLI_PROVIDERS } from '../../agents/types.js'
import { insertRunStep, insertToolCall } from '../../db/repos/telemetry.js'
import { newId, nowIso } from '../../lib/ids.js'
import { parseJsonOr } from '../../lib/json.js'
import { cacheWriteSplit, notePrefix } from './cache-telemetry.js'
import { liveUsageOf, type TurnUsage } from './live-usage.js'

type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>
type StreamResult = Awaited<ReturnType<Parameters<WrapStream>[0]['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never

function safeJson(value: unknown): string | null {
    if (value === undefined) return null
    try {
        return JSON.stringify(value)
    } catch {
        return null
    }
}

type ToolCallLike = { toolCallId?: string; toolName: string; input?: unknown }
type ToolResultLike = { toolCallId?: string; output?: unknown; isError?: boolean }

type StepLike = {
    finishReason?: string
    text?: string
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number; reasoningTokens?: number; cachedInputTokens?: number; inputTokenDetails?: { cacheWriteTokens?: number }; raw?: unknown }
    providerMetadata?: unknown
    request?: { body?: unknown }
    toolCalls?: ToolCallLike[]
    toolResults?: ToolResultLike[]
}

type RunRef = { agentId: string; sessionId: string; runId: string }
type StepTelemetry = RunRef & { provider: string; model: string; stepNumber: number; durationMs: number; costMicros: number | null }

export async function recordToolCall({ agentId, sessionId, runId }: RunRef, stepNumber: number, call: ToolCallLike, result: ToolResultLike | undefined): Promise<void> {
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
        isError: result && !result.isError ? 0 : 1,
        durationMs: null,
        createdAt: nowIso(),
    })
}

export type LiveToolCall = { toolCallId: string; toolName: string; input: unknown; output: unknown; isError: boolean }

// A CLI runs its own tools inside one step that lasts the whole turn. The raw stream is read rather
// than `onChunk`: the SDK turns a failed result into a `tool-error`, which `onChunk` never sees, and
// drops the `preliminary` flag of the command output Codex streams before a call ends. The usage of the
// turn so far comes the same way, and goes no further: the SDK has no part for it.
export function liveToolCallMiddleware(onResult: (call: LiveToolCall) => void, onUsage: (usage: TurnUsage) => void): LanguageModelMiddleware {
    return {
        specificationVersion: 'v3',
        async wrapStream({ doStream }) {
            const result = await doStream()
            const calls = new Map<string, { toolName: string; input: unknown }>()
            return {
                ...result,
                stream: result.stream.pipeThrough(
                    new TransformStream<StreamPart, StreamPart>({
                        transform(part, controller) {
                            const usage = liveUsageOf(part)
                            if (usage) return onUsage(usage)
                            controller.enqueue(part)
                            if (part.type === 'tool-call' && part.providerExecuted) {
                                calls.set(part.toolCallId, { toolName: part.toolName, input: part.input === '' ? {} : parseJsonOr(part.input, part.input) })
                                return
                            }
                            if (part.type !== 'tool-result' || part.preliminary) return
                            const call = calls.get(part.toolCallId)
                            if (!call) return
                            calls.delete(part.toolCallId)
                            onResult({ toolCallId: part.toolCallId, ...call, output: part.result, isError: part.isError === true })
                        },
                    }),
                ),
            }
        },
    }
}

// What a call wrote to the cache by TTL, and what broke the cached prefix of its conversation. A CLI
// builds its requests itself, out of the engine's sight: only its split is known. A summary is
// compared with the step before it but does not stand for the conversation's last request.
export function cacheTelemetryOf({ agentId, sessionId, provider }: { agentId: string; sessionId: string; provider: string }, step: Pick<StepLike, 'usage' | 'providerMetadata' | 'request'>, { summary = false } = {}) {
    const split = cacheWriteSplit(step.usage, step.providerMetadata)
    const body = CLI_PROVIDERS.has(provider as Provider) ? undefined : step.request?.body
    return { cacheWrite5mTokens: split.fiveMinutes, cacheWrite1hTokens: split.hour, prefixBreak: notePrefix(`${agentId}:${sessionId}`, body, step.usage, { keep: !summary }) }
}

// `recorded`: the calls a CLI turn already wrote as their results came back, while its single step ran.
export async function recordStepTelemetry(telemetry: StepTelemetry, step: StepLike, recorded: ReadonlySet<string> = new Set()): Promise<void> {
    const { agentId, sessionId, runId, provider, model, stepNumber, durationMs, costMicros } = telemetry
    const calls = step.toolCalls ?? []
    const results = step.toolResults ?? []
    await insertRunStep(agentId, {
        ...cacheTelemetryOf(telemetry, step),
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
        if (call.toolCallId && recorded.has(call.toolCallId)) continue
        await recordToolCall(telemetry, stepNumber, call, results.find(r => r.toolCallId === call.toolCallId))
    }
}
