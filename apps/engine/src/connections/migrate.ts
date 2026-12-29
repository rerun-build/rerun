import { mkdir } from 'node:fs/promises'
import { canonicalModelId, type BoxDefaultModel, type ModelRetirement, type ModelRoute, type Provider } from '@rerun/contracts'
import { connectionsDir } from '../config/paths.js'
import { listAgentIdsOnDisk, readAgentConfig } from '../agents/loader.js'
import { withAgentLock } from '../agents/lock.js'
import { clearAgentCache } from '../agents/registry.js'
import { writeAgentConfig } from '../agents/config-write.js'
import { listSchedules, updateScheduleAt } from '../schedules/loader.js'
import { listTriggers, setTriggerModel } from '../triggers/loader.js'
import { readBoxBackups, writeBoxBackups } from './backups.js'
import { logger } from '../lib/logger.js'
import { readBoxDefault, writeBoxDefault } from './default.js'
import { listConnectionIds, readConnectionConfig } from './loader.js'
import { readBoxRoutes, readSpaceRoutes, updateSpaceRoutes, writeBoxRoutes } from './routes.js'
import { ensureRerunConnection, patchConnection } from './store.js'

// The id a model should be read under today, given the provider of the connection that serves it.
type Rename = (id: string, provider: Provider | null) => string

const byAlias: Rename = (id, provider) => canonicalModelId(id, provider)

// Today's aliases, then a model a provider retired since this build, which the hub names (RER-1465).
function byRetirement(retirements: readonly ModelRetirement[]): Rename {
    return (id, provider) => retirements.find(retired => retired.provider === provider && retired.from === id)?.to ?? byAlias(id, provider)
}

const renamedIds = (ids: string[], provider: Provider, rename: Rename) => [...new Set(ids.map(id => rename(id, provider)))]

// Rerun Balanced is an alias now, and the id it used to be stays written in the connection of every box
// curated before it. Reading it under its current name is what keeps the model picker showing one
// Max instead of two. Runs on every boot rather than as a ladder step: the fold is a one-off, a
// rename is whatever the ids happen to be today.
async function renameAliasedModels(rename: Rename): Promise<void> {
    const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i])
    for (const id of await listConnectionIds()) {
        const config = await readConnectionConfig(id)
        const models = renamedIds(config.models, config.provider, rename)
        const extraModels = renamedIds(config.extraModels, config.provider, rename)
        if (sameIds(models, config.models) && sameIds(extraModels, config.extraModels)) continue
        await patchConnection(id, { models, extraModels })
        logger.info({ connection: id, models }, 'renamed aliased model ids on connection')
    }

    // The box default names a pair, and a default left on the old spelling no longer matches any
    // row: every agent following the box would drop through the ladder instead of reading it.
    const boxDefault = await readBoxDefault()
    if (!boxDefault) return
    const model = rename(boxDefault.model, await connectionProvider(boxDefault.connectionId))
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
async function renamedPin(pin: Pin, rename: Rename): Promise<string | null> {
    if (!pin.model) return null
    const model = rename(pin.model, (await connectionProvider(pin.connectionId)) ?? pin.provider)
    return model === pin.model ? null : model
}

// The coworkers (the Chief of Staff with them), their schedules, triggers, backups and routes, the box's
// own backups and routes, and the routes of its Boxes, that pinned a model under an id it has since lost.
// One that does not read is left as it is rather than keeping the rest, or the boot, from going on.
async function renameAliasedPins(rename: Rename): Promise<number> {
    let agentsMoved = 0
    for (const agentId of await listAgentIdsOnDisk()) {
        try {
            await withAgentLock(agentId, async () => {
                const config = await readAgentConfig(agentId)
                const model = await renamedPin(config, rename)
                const backups = config.backups && (await renamedBackups(config.backups, rename))
                const routes = config.routes && (await renamedRoutes(config.routes, rename))
                if (!model && !backups && !routes) return
                await writeAgentConfig(agentId, { ...config, ...(model ? { model } : {}), ...(backups ? { backups } : {}), ...(routes ? { routes } : {}) })
                agentsMoved++
                if (model) logger.info({ agent: agentId, from: config.model, to: model }, 'renamed aliased model on agent')
            })
            for (const schedule of await listSchedules(agentId)) {
                const model = await renamedPin(schedule, rename)
                if (model) await updateScheduleAt(agentId, schedule.slug, { model })
            }
            for (const trigger of await listTriggers(agentId)) {
                const model = await renamedPin(trigger, rename)
                if (model) await setTriggerModel(agentId, trigger.slug, model)
            }
        } catch (err) {
            logger.warn({ agent: agentId, err: (err as Error).message }, 'aliased model pins left as they are on agent')
        }
    }

    const current = await readBoxBackups()
    const backups = await renamedBackups(current.backups, rename)
    if (backups) await writeBoxBackups({ ...current, backups })

    const boxRoutes = await readBoxRoutes()
    const routes = await renamedRoutes(boxRoutes.routes, rename)
    if (routes) await writeBoxRoutes({ ...boxRoutes, routes })

    const spaces = await readSpaceRoutes()
    const renamedSpaces = await Promise.all(Object.entries(spaces).map(async ([spaceId, list]) => [spaceId, await renamedRoutes(list, rename)] as const))
    const moved = renamedSpaces.filter((entry): entry is readonly [string, ModelRoute[]] => entry[1] !== null)
    if (moved.length > 0) await updateSpaceRoutes(current => ({ ...current, ...Object.fromEntries(moved.filter(([spaceId]) => spaceId in current)) }))
    return agentsMoved
}

// The chain with today's ids, or null when it already names them.
async function renamedBackups(chain: readonly BoxDefaultModel[], rename: Rename): Promise<BoxDefaultModel[] | null> {
    const backups = await Promise.all(chain.map(async backup => ({ ...backup, model: rename(backup.model, await connectionProvider(backup.connectionId)) })))
    return backups.some((backup, i) => backup.model !== chain[i].model) ? backups : null
}

// A route on a model under a lost id would run on the fallback model instead of the one it names.
async function renamedRoutes(routes: readonly ModelRoute[], rename: Rename): Promise<ModelRoute[] | null> {
    const renamed = await Promise.all(
        routes.map(async route => (route.pick ? { ...route, pick: { ...route.pick, model: rename(route.pick.model, await connectionProvider(route.pick.connectionId)) } } : route)),
    )
    return renamed.some((route, i) => route.pick?.model !== routes[i].pick?.model) ? renamed : null
}

// Brings the connections in line with today's code on every boot, after the migration ladder:
// these are not steps in the data-dir's history but whatever the current ids and rules happen to be.
export async function reconcileConnections(): Promise<void> {
    await mkdir(connectionsDir(), { recursive: true })
    await ensureRerunConnection()
    await renameAliasedModels(byAlias)
    await renameAliasedPins(byAlias)
}

// A model a provider stopped serving after this build, moved to its successor on every connection,
// default, coworker, backup, route, schedule and trigger of the box. Called by the hub's daily sweep:
// the box needs no release for it, and nothing is kept, the next boot reads today's ids anyway.
// Unlike the boot, a live engine holds its agents loaded: they are dropped once every pin is rewritten.
export async function retireModels(retirements: readonly ModelRetirement[]): Promise<{ agentsMoved: number }> {
    const rename = byRetirement(retirements)
    await renameAliasedModels(rename)
    const agentsMoved = await renameAliasedPins(rename)
    clearAgentCache()
    return { agentsMoved }
}
