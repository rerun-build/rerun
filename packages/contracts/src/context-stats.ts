import type { MessageUsageMetadata, Usage, UsageSeed } from './token-usage.js'
import { discoveredContextWindow } from './discovered-windows.js'
import { modelContextWindow } from './models.js'

export type ContextStats = { used: number; max: number | undefined; usage: Usage; model: string | undefined; provider: string | undefined }

type MessageLike = { role: string; metadata?: unknown }

// A CLI provider runs its whole turn as one step, so its tokens add up every model call of the turn.
const WHOLE_TURN_PROVIDERS = new Set(['claude', 'codex'])

// The `context` block, when the engine captured one, is the real window occupancy. Without it,
// input tokens approximate occupancy for API providers, but for claude and codex they are the
// whole turn's cumulative bill (cache reads counted once per model call), so the gauge hides
// rather than lie: a run an older engine finished has no block.
function statsFrom(usage: Usage, provider: string | undefined, model: string | undefined): ContextStats | null {
    if (usage.context) return { used: usage.context.usedTokens, max: usage.context.maxTokens, usage, model, provider }
    if (provider && WHOLE_TURN_PROVIDERS.has(provider)) return null
    const used = usage.totalTokens ?? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
    return { used, max: undefined, usage, model, provider }
}

// Latest assistant usage drives the context gauge. A reopened conversation has none on its
// messages, so the usage of its last finished run, on the model it ran on, stands in until a turn streams.
export function contextStatsOf(messages: readonly MessageLike[], seed: UsageSeed | null, fallbackModel: string | undefined): ContextStats | null {
    for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i]
        if (message.role !== 'assistant') continue
        const meta = message.metadata as MessageUsageMetadata | undefined
        if (!meta?.usage) continue
        return statsFrom(meta.usage, meta.provider, meta.model ?? fallbackModel)
    }
    return seed ? statsFrom(seed.usage, seed.provider ?? undefined, seed.model ?? fallbackModel) : null
}

// What the whole conversation spent: its runs as the hub read them with the transcript, plus the
// turns streamed since, which are the only messages carrying metadata. A turn still streaming
// counts once it ends. Null when the hub could not read every run. Without a seed, only a
// conversation streamed whole on this screen is known: a reply read back carries no metadata, and
// leaving it out would show a floor as the total.
export function conversationTokensOf(messages: readonly MessageLike[], seed: UsageSeed | null): number | null {
    if (seed && seed.conversationTokens === undefined) return null
    let total = seed?.conversationTokens ?? 0
    let known = !!seed
    for (let index = 0; index < messages.length; index++) {
        const message = messages[index]
        if (message.role !== 'assistant') continue
        const turnTokens = (message.metadata as MessageUsageMetadata | undefined)?.turnTokens
        if (turnTokens === undefined) {
            if (!seed && index < messages.length - 1) return null
            continue
        }
        total += turnTokens
        known = true
    }
    return known ? total : null
}

// From here the context is getting short: the gauge takes a colour, and the web offers to start
// General over under it.
export const CONTEXT_SHORT_FROM = 0.75

export type ContextTone = 'muted' | 'warning' | 'destructive'

export function contextTone(ratio: number): ContextTone {
    if (ratio >= 0.85) return 'destructive'
    return ratio >= CONTEXT_SHORT_FROM ? 'warning' : 'muted'
}

// The size of the window: the engine's word, else the model's, else what the discovery read for it.
export function contextWindowOf(stats: ContextStats): number | undefined {
    return stats.max ?? modelContextWindow(stats.model, stats.provider) ?? (stats.model ? discoveredContextWindow(stats.model) : undefined)
}

// How full the window is, as the gauge says it. Null when neither the engine nor the model says how big it is.
export function contextPercentOf(stats: ContextStats | null): number | null {
    const max = stats && contextWindowOf(stats)
    return stats && max ? Math.round((stats.used / max) * 100) : null
}
