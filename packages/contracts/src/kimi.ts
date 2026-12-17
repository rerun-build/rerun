import { z } from 'zod'

// A Kimi Code plan runs through Moonshot's own CLI (`kimi`, Kimi Code CLI) over ACP, the way a Google AI
// plan runs through Antigravity's. The CLI names its models without a provider (`k3.1-pro`), and the same
// names belong to Kimi's pay-as-you-go platform and to OpenRouter: Rerun writes them `kimi/<id>`, so a
// model of the plan never reads as the same model reached with a key.
export const KIMI_MODEL_PREFIX = 'kimi/'

// The one model every coding tier serves (Plus and above, Andante and above on the legacy plans):
// what a connection runs before anyone picks.
export const KIMI_DEFAULT_MODEL = `${KIMI_MODEL_PREFIX}kimi-for-coding`

export function kimiModelId(cliModel: string): string {
    return `${KIMI_MODEL_PREFIX}${cliModel}`
}

// The CLI lists its models as `kimi-code/<id>` in `configOptions.model` (2.10.1): the provider it
// signed in, then the model.
const CLI_PROVIDER_PREFIX = 'kimi-code/'

// The model's own name, whichever way it is written (`kimi/k3.1-pro`, `kimi-code/k3.1-pro`, `k3.1-pro`).
export function bareKimiModel(model: string): string {
    for (const prefix of [KIMI_MODEL_PREFIX, CLI_PROVIDER_PREFIX]) if (model.startsWith(prefix)) return model.slice(prefix.length)
    return model
}

// The id the CLI takes back in `session/set_config_option`.
export function kimiCliModel(model: string): string {
    return `${CLI_PROVIDER_PREFIX}${bareKimiModel(model)}`
}

// Rerun's id for a value of `configOptions.model`.
export function kimiModelFromCli(value: string): string {
    return kimiModelId(bareKimiModel(value))
}

// K3 leaves the plan on 18/12/2026 (Kimi's notice): an account still lists it with "(Retiring Dec 18)",
// and Rerun never offers it.
export const KIMI_RETIRED_MODELS: ReadonlySet<string> = new Set(['k3', 'k3-256k'])

// K2.7 Code HighSpeed takes no thinking level: it always thinks, at its own depth. The other models of
// the plan take low, high and max (`think_efforts.valid_efforts` of `GET /coding/v1/models`).
export function kimiTakesEffort(model: string): boolean {
    return bareKimiModel(model) !== 'kimi-for-coding-highspeed'
}

// The region an account signs in on: kimi.ai (global) or kimi.com (mainland China). Rerun signs in on
// the global one only, and keeps the region with the connection so a later one can be told apart.
export const KIMI_REGION = 'global'

export const KIMI_PRICING_URL = 'https://www.kimi.com/code/#pricing'

// The tier a connection shows once `/usages` says the account has no Kimi Code plan, before a run is refused.
export const KIMI_NO_PLAN_TIER = 'kimi-no-plan'

// The windows `GET /coding/v1/usages` reports (the CLI's `parseManagedUsagePayload`, 2.10.1): the five
// hours, the week (legacy plans only), the month for everything Kimi bills and the month for code.
// `used_ratio` is 0 to 1, `reset_time` an ISO date. `{}` is an account without a Kimi Code plan.
const kimiUsageWindowSchema = z.object({ used_ratio: z.number().nullish(), reset_time: z.string().nullish() }).passthrough()
export const kimiUsagesSchema = z
    .object({
        usages: z
            .object({
                limit_5h: kimiUsageWindowSchema.nullish(),
                limit_7d: kimiUsageWindowSchema.nullish(),
                limit_month_total: kimiUsageWindowSchema.nullish(),
                limit_month_code: kimiUsageWindowSchema.nullish(),
            })
            .passthrough()
            .nullish(),
        // Extra Usage: once switched on, Kimi bills past the plan per token, without an error.
        boosterWallet: z.object({ amount: z.number().nullish(), amountLeft: z.number().nullish(), currency: z.string().nullish() }).passthrough().nullish(),
    })
    .passthrough()
export type KimiUsages = z.infer<typeof kimiUsagesSchema>
