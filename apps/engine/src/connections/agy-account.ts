import { MODEL_LABEL, agyModelId, type AccountTier } from '@rerun/contracts'
import type { AcpSession } from '../agents/acp/client.js'
import { logger } from '../lib/logger.js'
import { recordCliModels } from './cli-models.js'

// What Antigravity says of the account a connection signed in with. Kept apart from the reading of it
// (agy-models.ts), which needs a process: the loader and the store read and forget it.

// The Orchestrator models drive Antigravity's own sub-agents, which Rerun closes: never offered.
const ORCHESTRATOR = /^gemini-pro-orchestrator/

const tiers = new Map<string, AccountTier>()
const reportedUnknown = new Set<string>()

// The models the account is served, as `session/new` lists them in its model option, written the way
// Rerun names them. A model Rerun has no label for is still recorded, and said once in the log.
export function agyModelsOf(session: AcpSession): string[] {
    const option = session.configOptions?.find(entry => entry.id === 'model' || entry.category === 'model')
    const values = option?.options?.map(entry => entry.value).filter((value): value is string => typeof value === 'string' && !ORCHESTRATOR.test(value)) ?? []
    for (const value of values) {
        const id = agyModelId(value)
        if (!MODEL_LABEL[id] && !reportedUnknown.has(id)) {
            reportedUnknown.add(id)
            logger.info({ model: id }, 'antigravity serves a model Rerun has no label for')
        }
    }
    return values.map(agyModelId)
}

// Every session opened on the account brings its tier and its models: kept for the connection.
export function recordAgySession(connectionId: string, session: AcpSession): void {
    const tier = session._meta?.antigravity?.tier
    if (tier && typeof tier.id === 'string' && typeof tier.name === 'string') tiers.set(connectionId, { id: tier.id, name: tier.name })
    recordCliModels(connectionId, agyModelsOf(session), null, false)
}

export function readAccountTier(connectionId: string): AccountTier | null {
    return tiers.get(connectionId) ?? null
}

export function forgetAgyAccount(connectionId: string): void {
    tiers.delete(connectionId)
}
