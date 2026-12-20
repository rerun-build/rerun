import { COPILOT_TONES } from '@rerun/contracts'
import { chathubTurn, newCopilotConversation } from '../agents/microsoft/chathub.js'
import { logger } from '../lib/logger.js'
import { readCliModels, recordCliModels } from './cli-models.js'
import type { LoadedConnection } from './types.js'

// The models the licence serves this account, read once at sign-in with one short turn each and kept
// in the connection's `.env`: every turn spends the account's rate, so it is never read on a timer. A
// model refused later (`LlmDependencyForbidden`) leaves the list on its own (`recordRefusedModel`).
export const MICROSOFT_MODELS_KEY = 'MICROSOFT_MODELS'

const FORBIDDEN = /LlmDependencyForbidden|Unlicensed|NoLicense/i
const THROTTLED = /Throttled/i

export type CopilotModelProbe = { served: string[]; throttled: boolean }

// Measured on a paid licence (16/12/2026): a served model answers in about 2 s, Claude on a tenant that
// keeps Anthropic off answers `InternalError/LlmDependencyForbidden` as fast. A throttled account stops
// the reading: the models not read yet are kept, their first run says. Only a model the licence refuses
// leaves the list: a probe that failed must never lock a model that works.
export async function probeCopilotModels(accessToken: string, models = Object.keys(COPILOT_TONES)): Promise<CopilotModelProbe> {
    const served: string[] = []
    for (const [index, model] of models.entries()) {
        try {
            const reply = await chathubTurn(newCopilotConversation(), { accessToken, agentId: null, tone: COPILOT_TONES[model]!, text: 'Reply with the single word OK.' })
            const detail = `${reply.result?.value ?? ''} ${reply.result?.errorCode ?? ''} ${reply.result?.message ?? ''}`
            if (THROTTLED.test(detail)) return { served: [...served, ...models.slice(index)], throttled: true }
            if (!FORBIDDEN.test(detail)) served.push(model)
        } catch (err) {
            logger.warn({ model, err: err instanceof Error ? err.message : String(err) }, 'copilot model probe failed')
            served.push(model)
        }
    }
    return { served, throttled: false }
}

// The list kept with the connection, read back into the account's models when the engine loads it.
export function adoptCopilotModels(connection: LoadedConnection): void {
    if (connection.config.provider !== 'microsoft' || readCliModels(connection.id)) return
    const kept = connection.env[MICROSOFT_MODELS_KEY]
    if (kept) recordCliModels(connection.id, kept.split(',').filter(Boolean), null, false)
}
