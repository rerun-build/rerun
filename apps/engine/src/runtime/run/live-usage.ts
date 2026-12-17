import type { LanguageModelMiddleware } from 'ai'
import { sum } from '../../lib/sum.js'

type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>
type StreamPart = Awaited<ReturnType<Parameters<WrapStream>[0]['doStream']>>['stream'] extends ReadableStream<infer Part> ? Part : never
export type TurnUsage = Extract<StreamPart, { type: 'finish' }>['usage']

// The key the patched CLI providers (apps/engine/patches) put the usage of the turn so far under, in a
// `raw` part they send after each model call: a turn stopped or failed before its `finish` keeps it.
const LIVE_USAGE_KEY = 'rerunTurnUsage'

export function liveUsageOf(part: StreamPart): TurnUsage | undefined {
    if (part.type !== 'raw' || typeof part.rawValue !== 'object' || part.rawValue === null) return undefined
    return (part.rawValue as Record<string, TurnUsage | undefined>)[LIVE_USAGE_KEY]
}

export function liveUsagePart(usage: TurnUsage): StreamPart {
    return { type: 'raw', rawValue: { [LIVE_USAGE_KEY]: usage } }
}

// The shape a step row is written from, as the SDK hands it to `onStepFinish`.
export function stepUsageOf(usage: TurnUsage) {
    return {
        inputTokens: usage.inputTokens.total,
        outputTokens: usage.outputTokens.total,
        cachedInputTokens: usage.inputTokens.cacheRead,
        reasoningTokens: usage.outputTokens.reasoning,
        totalTokens: sum(usage.inputTokens.total, usage.outputTokens.total),
        inputTokenDetails: { cacheWriteTokens: usage.inputTokens.cacheWrite },
        raw: usage.raw,
    }
}
