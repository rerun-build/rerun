import { rerunUpstreamModelsSchema, type Provider, type RerunCatalogModel } from '@rerun/contracts'
import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'

// The hub can swap the model behind an alias, or serve Smart with Balanced once a trial starts,
// without the box knowing: what it last said is asked again after this long.
const FRESH_MS = 5 * 60_000
// A run that finds nothing known yet waits this long at most, then goes on without it.
const FIRST_WAIT_MS = 2_000
const FETCH_TIMEOUT_MS = 10_000

let known: Record<string, string> | undefined
// The models of its organization's catalogue the workspace may run on top of the tiers. Kept in memory
// only: the hub is the one place it lives, and a hub that predates it leaves the tiers alone.
let catalog: RerunCatalogModel[] = []
let askedAt = -Infinity

async function askHub(): Promise<void> {
    const { RERUN_HUB_BASE_URL: hub, RERUN_API_KEY: token } = env()
    if (!hub || !token) return
    const res = await fetch(`${hub.replace(/\/$/, '')}/api/llm/models`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`hub answered ${res.status}`)
    const answer = rerunUpstreamModelsSchema.parse(await res.json())
    known = answer.models
    catalog = answer.catalog ?? []
}

// A hub that fails or predates the route is asked again only once FRESH_MS has passed, so a run
// never waits on it twice in a row and the alias stands for itself meanwhile.
async function upstreamModels(): Promise<Record<string, string>> {
    if (Date.now() - askedAt >= FRESH_MS) {
        askedAt = Date.now()
        const asking = askHub().catch(err => logger.warn({ err: String(err) }, 'rerun upstream models unavailable'))
        if (!known) await Promise.race([asking, new Promise(resolve => setTimeout(resolve, FIRST_WAIT_MS).unref())])
    }
    return known ?? {}
}

// The model that answers a run: behind a Rerun alias, the one the hub serves it with.
export async function answeringModel(provider: Provider, model: string): Promise<string> {
    if (provider !== 'rerun') return model
    return (await upstreamModels())[model] ?? model
}

// What the box may run on the `rerun` connection beyond the tiers, read fresh enough for a model picker.
export async function rerunCatalog(): Promise<RerunCatalogModel[]> {
    await upstreamModels()
    return catalog
}

// Asked again now rather than within FRESH_MS: a model the organization has just added is being set as
// the workspace's default.
export async function refreshRerunCatalog(): Promise<RerunCatalogModel[]> {
    askedAt = Date.now()
    await askHub().catch(err => logger.warn({ err: String(err) }, 'rerun upstream models unavailable'))
    return catalog
}

// The same, without waiting on the hub: for the checks a run makes on every step.
export function knownRerunCatalog(): RerunCatalogModel[] {
    return catalog
}

export function rerunCatalogModel(model: string | null | undefined): RerunCatalogModel | undefined {
    return model ? catalog.find(entry => entry.id === model) : undefined
}
