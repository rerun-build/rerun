import type { streamText } from 'ai'
import { azureModelOf, effortFor, type Provider, type ReasoningEffort } from '@rerun/contracts'
import { opencodeModel } from '../connections/opencode-catalog.js'
import type { LoadedConnection } from '../connections/types.js'
import { behaviourOf } from './opencode.js'
import type { ModelOverride } from './providers.js'
import type { LoadedAgent } from './types.js'

type ProviderOptions = NonNullable<Parameters<typeof streamText>[0]['providerOptions']>

// Every provider that can show its work is asked to show it, and the model decides when there is
// anything to show: `adaptive` on Anthropic, and on the others a summary of reasoning the model
// already produces and already bills for. `claude` and `codex` drive their CLI through
// `defaultSettings` instead, and `rerun` / `openrouter` ask for it in the request body
// (see openrouter-reasoning.ts) because the OpenAI chat wire format has no field for it.
const REASONING_OPTIONS: Partial<Record<Provider, ProviderOptions>> = {
    anthropic: { anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } },
    openai: { openai: { reasoningSummary: 'auto' } },
    google: { google: { thinkingConfig: { includeThoughts: true } } },
}

// Claude 4.5 answers 400 to adaptive thinking; every later Claude model takes it.
const takesAdaptiveThinking = (model: string) => !/claude-(?:haiku|sonnet|opus)-4-5/.test(model)

// An OpenCode model is asked the way its format asks, and only when OpenCode says it reasons: the
// chat format has no field for it, the model reasons or not on its own.
export function reasoningProviderOptions(provider: Provider, model = '', connection?: LoadedConnection | null): ProviderOptions | undefined {
    if (provider === 'opencode' && !opencodeModel(model)?.reasoning) return undefined
    const behaviour = behaviourOf(provider, model, connection)
    const served = provider === 'azure' ? azureModelOf(connection?.config.azure, model) : model
    if (behaviour === 'anthropic' && !takesAdaptiveThinking(served)) return undefined
    return REASONING_OPTIONS[behaviour]
}

// One level deep on purpose: `openai` already carries the `promptCacheKey` that applyCaching put
// there, and a plain spread of the two objects would drop it.
export function mergeProviderOptions(base: ProviderOptions | undefined, extra: ProviderOptions | undefined): ProviderOptions | undefined {
    if (!base) return extra
    if (!extra) return base
    const merged: ProviderOptions = { ...base }
    for (const [provider, options] of Object.entries(extra)) {
        merged[provider] = { ...merged[provider], ...options }
    }
    return merged
}

// The effort a run asks for. The turn's pick (a conversation's, a routine's) wins, on a backup too;
// without one, the agent's own effort goes with the model it was picked for, so a backup, a handover
// or a routine pinned to another model runs on that model's default. A level the model does not take
// comes down to the deepest it does.
export function runEffort(agent: Pick<LoadedAgent, 'config'>, override: ModelOverride | undefined, provider: Provider, model: string): ReasoningEffort | null {
    const effort = override?.effort !== undefined ? override.effort : model === agent.config.model ? agent.config.effort : null
    return effortFor(provider, model, effort)
}

// The effort in each API's own words. The CLIs and OpenRouter take theirs elsewhere (see
// `resolveModel`). `forceReasoning`: the OpenAI SDK only sends an effort to the models it knows to
// reason, a list the GPT-6 ids are not on yet. Google's object is whole because the merge is one
// level deep and would otherwise drop `includeThoughts`. A custom endpoint goes without
// `forceReasoning` over chat, which would send the system prompt as a `developer` message most such
// servers do not know: its Responses wire adds it (see custom-endpoint-wire.ts). An Azure deployment
// takes the effort the way the format it is spoken to in does.
export function effortProviderOptions(provider: Provider, effort: ReasoningEffort | null, model = '', connection?: LoadedConnection | null): ProviderOptions | undefined {
    if (!effort) return undefined
    if (provider === 'azure') {
        const behaviour = behaviourOf(provider, model, connection)
        return effortProviderOptions(behaviour === 'openrouter' ? 'custom' : behaviour, effort)
    }
    switch (provider) {
        case 'anthropic':
            return { anthropic: { effort } }
        case 'openai':
        case 'grok':
            return { openai: { reasoningEffort: effort, forceReasoning: true } }
        case 'custom':
            return { openai: { reasoningEffort: effort } }
        case 'google':
            return { google: { thinkingConfig: { includeThoughts: true, thinkingLevel: effort } } }
        case 'codex':
            return { 'codex-app-server': { effort } }
        default:
            return undefined
    }
}

// What every request of a run asks its provider beside the prompt: the cache key, the reasoning and the
// effort. A summary read from the cache asks the same, or the provider would not read it.
export function requestProviderOptions(provider: Provider, model: string, effort: ReasoningEffort | null | undefined, cachingOptions: ProviderOptions | undefined, connection?: LoadedConnection | null): ProviderOptions | undefined {
    return mergeProviderOptions(mergeProviderOptions(cachingOptions, reasoningProviderOptions(provider, model, connection)), effortProviderOptions(provider, effort ?? null, model, connection))
}
