import { KIMI_NO_PLAN, KIMI_NO_PLAN_TIER, KIMI_RETIRED_MODELS, MODEL_LABEL, bareKimiModel, kimiModelFromCli, type AccountTier, type KimiUsages } from '@rerun/contracts'
import type { AcpSession } from '../agents/acp/client.js'
import { jwtClaims } from '../lib/jwt.js'
import { logger } from '../lib/logger.js'
import { recordCliModels } from './cli-models.js'
import { readKimiToken } from './kimi-auth.js'

export type KimiAccount = { refreshToken: string; accountId: string }

// Kimi's access token is a JWT naming the account in its `user_id` claim (the CLI's own
// `userIdFromAccessToken`, 2.10.1). Neither the token nor the CLI's folder gives an email.
export function kimiAccountIdOf(accessToken: string): string {
    const userId = jwtClaims(accessToken)?.user_id
    return typeof userId === 'string' ? userId : ''
}

// The account a `kimi login` just signed in, read off what it wrote in its folder.
export async function readKimiAccount(home: string): Promise<KimiAccount | null> {
    const token = await readKimiToken(home)
    if (!token) return null
    return { refreshToken: token.refreshToken, accountId: kimiAccountIdOf(token.accessToken) }
}

const reportedUnknown = new Set<string>()

// The models the account lists, as `session/new` gives them in its model option (`kimi-code/<id>`),
// written the way Rerun names them. Kimi lists every model of the plan whatever the tier: a model the
// tier does not serve is only known from its refusal. A retiring model is never offered.
export function kimiModelsOf(session: AcpSession): string[] {
    const option = session.configOptions?.find(entry => entry.id === 'model' || entry.category === 'model')
    const values = option?.options?.map(entry => entry.value).filter((value): value is string => typeof value === 'string' && !KIMI_RETIRED_MODELS.has(bareKimiModel(value))) ?? []
    const models = values.map(kimiModelFromCli)
    for (const id of models) {
        if (!MODEL_LABEL[id] && !reportedUnknown.has(id)) {
            reportedUnknown.add(id)
            logger.info({ model: id }, 'kimi serves a model Rerun has no label for')
        }
    }
    return models
}

// Every session opened on the account brings its models: kept for the connection.
export function recordKimiSession(connectionId: string, session: AcpSession): void {
    recordCliModels(connectionId, kimiModelsOf(session), null, false)
}

const tiers = new Map<string, AccountTier>()

// `/usages` answers `{}` for an account without a Kimi Code plan (measured 17/12/2026): the connection
// says so from its sign-in, instead of looking ready until its first run is refused.
export function recordKimiPlanTier(connectionId: string, usages: KimiUsages | null): void {
    if (!usages) return
    if (usages.usages) tiers.delete(connectionId)
    else tiers.set(connectionId, { id: KIMI_NO_PLAN_TIER, name: KIMI_NO_PLAN })
}

export function readKimiTier(connectionId: string): AccountTier | null {
    return tiers.get(connectionId) ?? null
}

export function forgetKimiAccount(connectionId: string): void {
    tiers.delete(connectionId)
}
