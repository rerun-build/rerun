import { z } from 'zod'

// A Google AI plan runs through Antigravity's own CLI (`agy`), the way a ChatGPT plan runs through
// Codex. The CLI names its models without a provider (`gemini-4-neon`, `claude-opus-5-5`), and those
// names already belong to the Gemini API and to Claude: Rerun writes them `agy/<id>`, so a model of
// the plan never reads as the same model reached with a key.
export const AGY_MODEL_PREFIX = 'agy/'

// Served on every tier, the free one included (`session/new` on a Workspace account, 16/12/2026),
// like Gemini Helium since 18/12/2026: what a connection runs before anyone picks.
export const AGY_DEFAULT_MODEL = `${AGY_MODEL_PREFIX}gemini-4-hydrogen`

export function agyModelId(cliModel: string): string {
    return `${AGY_MODEL_PREFIX}${cliModel}`
}

// The id the CLI takes back in `session/set_config_option`.
export function agyCliModel(model: string): string {
    return model.startsWith(AGY_MODEL_PREFIX) ? model.slice(AGY_MODEL_PREFIX.length) : model
}

// What `_meta.antigravity.tier` names the tier of an account with no Google AI plan: Hydrogen and
// Helium, on a weekly allowance. A Google Workspace account is always on it, whatever its Workspace plan.
export const ANTIGRAVITY_FREE_TIER = 'free-tier'

// Every model of the plan takes an image in the prompt (`promptCapabilities.image`), GPT-OSS aside.
export function antigravitySeesImages(model: string): boolean {
    return !agyCliModel(model).startsWith('gpt-oss')
}

// The plan meters Claude and GPT apart from Gemini (`agy usage --json`: groups "Gemini Models" and
// "Claude and GPT models", bucket ids `gemini-*` and `3p-*`): one spent leaves the other running.
export type AntigravityQuotaGroup = 'gemini' | '3p'

export function antigravityQuotaGroup(model: string): AntigravityQuotaGroup {
    const cli = agyCliModel(model)
    return cli.startsWith('claude-') || cli.startsWith('gpt-') ? '3p' : 'gemini'
}

// The label the engine gives the windows of the Claude and GPT models of the plan, which run out
// apart from Gemini's: `session` and `weekly` windows carrying it meter those models alone.
export const AGY_THIRD_PARTY_WINDOW_LABEL = 'Claude and GPT'

// The window a model draws from: a Claude or a GPT model only the windows of its group, a Gemini the
// unlabelled ones and the one of its own name.
export function antigravityWindowMeters(window: { kind: string; label: string | null }, model: string, modelName: string): boolean {
    if (antigravityQuotaGroup(model) === '3p') return window.label === AGY_THIRD_PARTY_WINDOW_LABEL
    return window.label === null || (window.kind === 'model' && window.label === modelName)
}

// Antigravity signs in on the box itself: `agy` prints a Google link, the person signs in and pastes
// back the code Google shows, and only the CLI that printed the link can redeem it. `ticket` seals the
// box's sign-in session to the person who started it; `expiresAt` (ms) is when the box lets it go.
export const antigravitySignInStartSchema = z.object({ ticket: z.string(), verificationUrl: z.string(), expiresAt: z.number() })
export type AntigravitySignInStart = z.infer<typeof antigravitySignInStartSchema>

// The code Google shows, or the whole address of the page it is shown on: the CLI takes either.
export const ANTIGRAVITY_CODE_MAX_LENGTH = 2048

export const antigravitySignInFinishInputSchema = z.object({
    ticket: z.string().min(1),
    code: z
        .string()
        .trim()
        .min(1)
        .max(ANTIGRAVITY_CODE_MAX_LENGTH)
        .refine(code => !/[\u0000-\u001f\u007f]/.test(code)),
    connectionId: z.string().optional(),
    name: z.string().trim().min(1).optional(),
})
export type AntigravitySignInFinishInput = z.infer<typeof antigravitySignInFinishInputSchema>
