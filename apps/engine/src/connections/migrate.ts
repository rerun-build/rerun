import { mkdir } from 'node:fs/promises'
import { canonicalModelId, canonicalModelIds, type BoxDefaultModel, type Provider } from '@rerun/contracts'
import { connectionsDir } from '../config/paths.js'
import { listAgentIdsOnDisk, readAgentConfig } from '../agents/loader.js'
import { withAgentLock } from '../agents/lock.js'
import { writeAgentConfig } from '../agents/config-write.js'
import { listSchedules, updateScheduleAt } from '../schedules/loader.js'
import { listTriggers, setTriggerModel } from '../triggers/loader.js'
import { readBoxBackups, writeBoxBackups } from './backups.js'
import { logger } from '../lib/logger.js'
import { readBoxDefault, writeBoxDefault } from './default.js'
import { listConnectionIds, readConnectionConfig } from './loader.js'
import { ensureRerunConnection, patchConnection } from './store.js'

// Rerun Balanced is an alias now, and the id it used to be stays written in the connection of every box
// curated before it. Reading it under its current name is what keeps the model picker showing one
// Max instead of two. Runs on every boot rather than as a ladder step: the fold is a one-off, a
// rename is whatever the ids happen to be today.
async function renameAliasedModels(): Promise<void> {
    const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i])
    for (const id of await listConnectionIds()) {
        const config = await readConnectionConfig(id)
        const models = canonicalModelIds(config.models, config.provider)
        const extraModels = canonicalModelIds(config.extraModels, config.provider)
        if (sameIds(models, config.models) && sameIds(extraModels, config.extraModels)) continue
        await patchConnection(id, { models, extraModels })
        logger.info({ connection: id, models }, 'renamed aliased model ids on connection')
    }

    // The box default names a pair, and a default left on the old spelling no longer matches any
    // row: every agent following the box would drop through the ladder instead of reading it.
    const boxDefault = await readBoxDefault()
    if (!boxDefault) return
    const model = canonicalModelId(boxDefault.model, await connectionProvider(boxDefault.connectionId))
    if (model !== boxDefault.model) await writeBoxDefault({ ...boxDefault, model })
}

async function connectionProvider(connectionId: string | null | undefined): Promise<Provider | null> {
    if (!connectionId) return null
    return readConnectionConfig(connectionId).then(
        config => config.provider,
        () => null,
    )
}

type Pin = { connectionId: string | null; provider: Provider | null; model: string | null }

// The id a pin should now name, or null when it already names today's. A pin is run as written, so
// one left on a model its provider retired fails every run instead of falling back.
async function renamedPin(pin: Pin): Promise<string | null> {
    if (!pin.model) return null
    const model = canonicalModelId(pin.model, (await connectionProvider(pin.connectionId)) ?? pin.provider)
    return model === pin.model ? null : model
}

// The coworkers, schedules, triggers and backups that pinned a model under an id it has since lost.
// One that does not read is left as it is rather than keeping the rest, or the boot, from going on.
async function renameAliasedPins(): Promise<void> {
    for (const agentId of await listAgentIdsOnDisk()) {
        try {
            await withAgentLock(agentId, async () => {
                const config = await readAgentConfig(agentId)
                const model = await renamedPin(config)
                const backups = config.backups && (await renamedBackups(config.backups))
                if (!model && !backups) return
                await writeAgentConfig(agentId, { ...config, ...(model ? { model } : {}), ...(backups ? { backups } : {}) })
                if (model) logger.info({ agent: agentId, from: config.model, to: model }, 'renamed aliased model on agent')
            })
            for (const schedule of await listSchedules(agentId)) {
                const model = await renamedPin(schedule)
                if (model) await updateScheduleAt(agentId, schedule.slug, { model })
            }
            for (const trigger of await listTriggers(agentId)) {
                const model = await renamedPin(trigger)
                if (model) await setTriggerModel(agentId, trigger.slug, model)
            }
        } catch (err) {
            logger.warn({ agent: agentId, err: (err as Error).message }, 'aliased model pins left as they are on agent')
        }
    }

    const current = await readBoxBackups()
    const backups = await renamedBackups(current.backups)
    if (backups) await writeBoxBackups({ ...current, backups })
}

// The chain with today's ids, or null when it already names them.
async function renamedBackups(chain: readonly BoxDefaultModel[]): Promise<BoxDefaultModel[] | null> {
    const backups = await Promise.all(chain.map(async backup => ({ ...backup, model: canonicalModelId(backup.model, await connectionProvider(backup.connectionId)) })))
    return backups.some((backup, i) => backup.model !== chain[i].model) ? backups : null
}

// Brings the connections in line with today's code on every boot, after the migration ladder:
// these are not steps in the data-dir's history but whatever the current ids and rules happen to be.
export async function reconcileConnections(): Promise<void> {
    await mkdir(connectionsDir(), { recursive: true })
    await ensureRerunConnection()
    await renameAliasedModels()
    await renameAliasedPins()
}
