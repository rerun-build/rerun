import { z } from 'zod'
import type { Provider } from './agent.js'
import { agyCliModel } from './antigravity.js'
import { kimiTakesEffort } from './kimi.js'

// How long a model thinks before it answers, from the lightest level to the deepest. No level at all
// (null) leaves the provider's own default, and the request exactly as it was before the setting
// existed. Each model offers its own slice of this ladder (`reasoningEffortsOf`).
export const REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const
export const reasoningEffortSchema = z.enum(REASONING_EFFORTS)
export type ReasoningEffort = z.infer<typeof reasoningEffortSchema>

// A level read back from a file anyone may have edited: anything else is no level at all.
export function asReasoningEffort(value: unknown): ReasoningEffort | null {
    const parsed = reasoningEffortSchema.safeParse(value)
    return parsed.success ? parsed.data : null
}

// The message key of each level: the web picker and the app's model sheet name them the same in
// their own namespaces.
export const REASONING_EFFORT_KEY = {
    default: 'effortDefault',
    low: 'effortLow',
    medium: 'effortMedium',
    high: 'effortHigh',
    xhigh: 'effortXhigh',
    max: 'effortMax',
    ultra: 'effortUltra',
} as const

const LOW_TO_HIGH: readonly ReasoningEffort[] = ['low', 'medium', 'high']
const LOW_TO_XHIGH: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh']
const LOW_TO_MAX: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']
const LOW_TO_ULTRA: readonly ReasoningEffort[] = REASONING_EFFORTS
const CLAUDE_4_6: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'max']
const NONE: readonly ReasoningEffort[] = []

// Read off the model catalog the Claude CLI ships (claude-agent-sdk 0.3.355): every Claude from 4.7
// on takes `xhigh` and `max`, the 4.6 pair takes `max` but not `xhigh`, Haiku 4.5 answers 400 to any
// effort. An older or unknown id keeps the three levels every effort-capable Claude takes.
function claudeEfforts(model: string): readonly ReasoningEffort[] {
    const version = /claude-(opus|sonnet|haiku|fable|mythos)-(\d+)(?:[-.](\d)(?!\d))?/.exec(model)
    if (!version) return LOW_TO_HIGH
    const [, family, major, minor = '0'] = version
    const release = Number(major) * 10 + Number(minor)
    if (family === 'haiku' && release === 45) return NONE
    if (release >= 47) return LOW_TO_MAX
    if (release === 46) return CLAUDE_4_6
    return LOW_TO_HIGH
}

// Read off the model catalog of the Codex CLI the boxes run (0.170.0, `supported_reasoning_levels`):
// GPT-5.6 and later go up to `ultra`, except the `luna` models, which stop at `max`; earlier ones
// stop at `xhigh`, which every Codex model takes.
function codexEfforts(model: string): readonly ReasoningEffort[] {
    const version = /^gpt-(\d+)(?:\.(\d+))?/.exec(model)
    if (!version) return LOW_TO_XHIGH
    const release = Number(version[1]) * 100 + Number(version[2] ?? 0)
    if (release < 506) return LOW_TO_XHIGH
    return model.includes('-luna') ? LOW_TO_MAX : LOW_TO_ULTRA
}

const MEDIUM_TO_HIGH: readonly ReasoningEffort[] = ['medium', 'high']

// Read off `models.availableModels` of Antigravity's `session/new` on Google AI Pro (1.5.32): each model
// is listed once per level it takes (`gemini-4-neon-xhigh`). Argon from the slugs of `agy models` on
// Ultra; GPT-OSS lists none. Helium from Antigravity's model page (20/12/2026): Low to Extra high.
function antigravityEfforts(model: string): readonly ReasoningEffort[] {
    const cli = agyCliModel(model)
    if (cli.startsWith('gemini-4-neon') || cli.startsWith('gemini-4-hydrogen') || cli.startsWith('gemini-helium')) return LOW_TO_XHIGH
    if (cli.startsWith('gemini-4-argon')) return MEDIUM_TO_HIGH
    if (cli.startsWith('gpt-oss')) return NONE
    return LOW_TO_HIGH
}

// Kimi Code takes low, high and max (`think_efforts.valid_efforts`, 17/12/2026), never off: thinking
// cannot be turned off on K3.1 Pro, and K2.8 without it is another model.
const KIMI_EFFORTS: readonly ReasoningEffort[] = ['low', 'high', 'max']

// A deployment of an Azure resource is named after its model when Rerun created it; a name chosen by
// hand says nothing, and gets no level rather than one the model may answer with a 400. Azure takes
// `xhigh` and `max` on GPT-5.6 and later over Responses, and Claude the levels Anthropic gives it.
function azureEfforts(deployment: string): readonly ReasoningEffort[] {
    if (/^claude-/i.test(deployment)) return claudeEfforts(deployment)
    const version = /^gpt-(\d+)(?:\.(\d+))?/i.exec(deployment)
    if (version) {
        const release = Number(version[1]) * 100 + Number(version[2] ?? 0)
        if (release >= 506) return LOW_TO_MAX
        return release >= 500 ? LOW_TO_HIGH : NONE
    }
    return /^o\d/i.test(deployment) ? LOW_TO_HIGH : NONE
}

// The levels a model takes on this connection, lightest first; empty when it takes none. The Rerun
// tiers set their own on the hub and OpenCode serves models nobody vouches for: neither gets one.
// The OpenAI API, Gemini, Grok, OpenRouter and custom endpoints keep the three common levels; a custom
// endpoint's model (MiniMax thinks at `max` unless told otherwise) is sent one only once it is picked.
export function reasoningEffortsOf(provider: Provider | null | undefined, model: string | null | undefined): readonly ReasoningEffort[] {
    if (!provider || !model) return NONE
    switch (provider) {
        case 'claude':
        case 'anthropic':
            return claudeEfforts(model)
        case 'codex':
            return codexEfforts(model)
        case 'antigravity':
            return antigravityEfforts(model)
        case 'kimi':
            return kimiTakesEffort(model) ? KIMI_EFFORTS : NONE
        case 'azure':
            return azureEfforts(model)
        case 'grok':
        case 'custom':
            return LOW_TO_HIGH
        case 'openai':
            return /^gpt-[56]/.test(model) ? LOW_TO_HIGH : NONE
        case 'google':
            return model.startsWith('gemini-') ? LOW_TO_HIGH : NONE
        case 'openrouter':
            if (model.startsWith('anthropic/')) return claudeEfforts(model).length > 0 ? LOW_TO_HIGH : NONE
            return model.startsWith('openai/') || model.startsWith('google/') ? LOW_TO_HIGH : NONE
        default:
            return NONE
    }
}

// What a reader that only knows the three common levels gets instead (an older engine, a shipped
// build of the app): a deeper level reads as `high`, the deepest it knows.
export function commonReasoningEffort(effort: ReasoningEffort): ReasoningEffort {
    return LOW_TO_HIGH.includes(effort) ? effort : 'high'
}

export function acceptsReasoningEffort(provider: Provider | null | undefined, model: string | null | undefined): boolean {
    return reasoningEffortsOf(provider, model).length > 0
}

// Why a level cannot be saved for a model, or null: said the same way by the hub's tools and the coworker's own.
export function effortRefusal(provider: Provider | null | undefined, model: string, effort: ReasoningEffort): string | null {
    const levels = reasoningEffortsOf(provider, model)
    if (levels.length === 0) return `${model} takes no reasoning effort: leave effort out, or pass null.`
    return levels.includes(effort) ? null : `${model} does not take effort "${effort}". It takes: ${levels.join(', ')}.`
}

// The level a model is actually asked for: the one picked when the model takes it, else the deepest
// it takes below that, else none. An effort picked for another model (a backup, a delegation, a
// conversation that changed model) never reaches a model that would refuse it.
export function effortFor(provider: Provider | null | undefined, model: string | null | undefined, effort: ReasoningEffort | null | undefined): ReasoningEffort | null {
    if (!effort) return null
    const rank = REASONING_EFFORTS.indexOf(effort)
    const below = reasoningEffortsOf(provider, model).filter(level => REASONING_EFFORTS.indexOf(level) <= rank)
    return below[below.length - 1] ?? null
}
