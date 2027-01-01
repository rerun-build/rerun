import type { z } from 'zod'
import { RERUN_MODELS, type providerSchema } from './agent.js'
import { OPENCODE_DEFAULT_MODEL, isFreeOpencodeModel } from './opencode.js'
import { OPENCODE_SNAPSHOT } from './opencode-snapshot.js'
import { AGY_DEFAULT_MODEL, agyModelId } from './antigravity.js'
import { KIMI_DEFAULT_MODEL, kimiModelId } from './kimi.js'
import { COPILOT_DEFAULT_MODEL, COPILOT_TONES } from './microsoft.js'

// What a freshly created connection offers before anyone curates it, and what the boot migration
// seeds an imported credential with. The engine needs these ids without depending on the UI, so
// they live here; `ENGINE_MODEL_CATALOG` in the UI carries the labels and power ratings for the
// same ids and a test keeps the two lists equal. An id added here is switched on, at the end of the
// list, for the connections of its provider already there by the hub's next daily sweep (RER-1632): no
// data-dir step.
export const DEFAULT_CONNECTION_MODELS: Record<z.infer<typeof providerSchema>, string[]> = {
    // A connection's first model is what it runs when none is named. On a subscription that is one
    // step below the top tier: not every plan includes the top model, and a box that adopts it on
    // connect fails its very first run ("Fable 5.1 requires usage credits").
    rerun: [RERUN_MODELS.balanced, RERUN_MODELS.fast, RERUN_MODELS.smart],
    anthropic: [
        'claude-fable-5-2',
        'claude-fable-5-1',
        'claude-fable-5',
        'claude-opus-5-6',
        'claude-opus-5-5',
        'claude-opus-5',
        'claude-opus-4-8',
        'claude-sonnet-5-6',
        'claude-sonnet-5-5',
        'claude-sonnet-5',
        'claude-sonnet-4-6',
        'claude-haiku-5-5',
        'claude-haiku-4-5-20251001',
    ],
    // Claude Code's own picker, id for id. `[1m]` is how the CLI names the 1M-context variant of a
    // model: only Opus 4.6 and Sonnet 4.6 still need it, the other `[1m]` ids stay for the connections
    // that carry them (`CLAUDE_NATIVE_1M` in `models.ts`). The latest Sonnet leads: on Opus, coworkers and
    // their sub-coworkers spent a Pro plan's 5-hour limit in minutes (RER-988). Opus stays one pick away.
    claude: [
        'claude-sonnet-5-6',
        'claude-opus-5-6',
        'claude-sonnet-5-5',
        'claude-opus-5-5',
        'claude-fable-5-2',
        'claude-fable-5-1',
        'claude-fable-5',
        'claude-opus-5',
        'claude-opus-4-8[1m]',
        'claude-opus-4-7[1m]',
        'claude-opus-4-6[1m]',
        'claude-sonnet-5[1m]',
        'claude-sonnet-4-6[1m]',
        'claude-sonnet-4-6',
        'claude-haiku-5-5',
        'claude-haiku-4-5',
    ],
    codex: ['gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.3-astra', 'gpt-6-astra', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'],
    openai: ['gpt-6-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-sol', 'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini'],
    google: ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-helium', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
    // The latest Sonnet leads: on Fable every OpenRouter step billed several times a Sonnet one, for
    // the Chief of Staff and every coworker of the box that adopted it (RER-1394).
    openrouter: [
        'anthropic/claude-sonnet-5.6',
        'anthropic/claude-sonnet-5.5',
        'anthropic/claude-fable-5.2',
        'anthropic/claude-fable-5.1',
        'anthropic/claude-opus-5.6',
        'anthropic/claude-opus-5.5',
        'openai/gpt-6.2-astra',
        'openai/gpt-6.2-sol',
        'openai/gpt-6.3-astra',
        'openai/gpt-6-astra',
        'openai/gpt-6.1-sol',
        'openai/gpt-6-sol',
        'openai/gpt-6-luna',
        'google/gemini-4-argon',
        'google/gemini-helium',
        'google/gemini-3.8-flash',
        'x-ai/grok-4.7',
        'moonshotai/kimi-k3.1-pro',
        'deepseek/deepseek-v4-pro',
        'xiaomi/mimo-v2.6-pro',
        'qwen/qwen3.8-flash',
        'minimax/minimax-m3.1-flash',
    ],
    // Every model the Go plan charges for, the default first. Console models are paid per token
    // from the account's credits, and a free Go model can train on what it is sent, so both start
    // switched off: they are listed, and switched on one by one.
    opencode: [
        OPENCODE_DEFAULT_MODEL,
        ...OPENCODE_SNAPSHOT.filter(model => model.plan === 'go' && !isFreeOpencodeModel(model.price) && model.id !== OPENCODE_DEFAULT_MODEL).map(model => model.id),
    ],
    // Only the endpoint knows what it serves: the models arrive with the connection, read off it.
    custom: [],
    // Grok Build's own list for the account (`GET /v1/models`), the fast variant after the model it
    // speeds up: it spends the week's allowance twice as fast.
    grok: ['grok-4.6', 'grok-4.7', 'grok-4.7-build-fast', 'grok-4.5'],
    // What Antigravity's `session/new` lists on Google AI Pro (16/12/2026), Hydrogen first: with Helium
    // (18/12/2026), the models every tier serves. Argon and GPT-OSS come with Ultra. The account's own list decides what
    // a connection runs (`cliServesModel`). The Orchestrator models drive Antigravity's own sub-agents,
    // which Rerun closes: they are never offered.
    antigravity: [AGY_DEFAULT_MODEL, agyModelId('gemini-helium'), agyModelId('gemini-4-neon'), agyModelId('gemini-4-carbon'), agyModelId('claude-sonnet-5-5'), agyModelId('claude-opus-5-5'), agyModelId('gemini-4-argon'), agyModelId('gpt-oss-120b')],
    // What Kimi Code CLI lists on every account (17/12/2026), K2.8 first: the only model every coding tier
    // serves. The HighSpeed models come with Pro; the account's own list decides what a connection runs.
    kimi: [KIMI_DEFAULT_MODEL, kimiModelId('k3.1-pro'), kimiModelId('k3.1-pro-highspeed'), kimiModelId('kimi-for-coding-highspeed')],
    // The resource's deployments, read off it or created with it.
    azure: [],
    // GPT-5.6 Think first: the model that follows Rerun's tools best (16/12/2026). What the licence serves
    // the account decides (`cliServesModel`).
    microsoft: [COPILOT_DEFAULT_MODEL, ...Object.keys(COPILOT_TONES).filter(model => model !== COPILOT_DEFAULT_MODEL)],
}
