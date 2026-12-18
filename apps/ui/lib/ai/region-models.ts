import { openRouterApiBase, openRouterRegionProblem, type AiRegion } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'

// Only the keys of an OpenRouter Business account reach a regional route.
export async function assertKeyReachesRegion(region: AiRegion, key: string): Promise<void> {
    const problem = await openRouterRegionProblem(region, key)
    if (problem) throw new AppError('openRouterKeyNotRegional', problem)
}

// The models each OpenRouter route serves, by id, with the name OpenRouter gives them. A regional
// route lists only the models one of its region's providers serves. Read at most once an hour per
// route by each hub; null while a route does not answer, which flags nothing.
const FRESH_MS = 60 * 60_000
const lists = new Map<AiRegion, { names: Map<string, string>; readAt: number }>()

type Listing = { id?: unknown; name?: unknown }

export async function routeModels(region: AiRegion, now = Date.now()): Promise<Map<string, string> | null> {
    const known = lists.get(region)
    if (known && now - known.readAt < FRESH_MS) return known.names
    const res = await fetch(`${openRouterApiBase(region)}/models`, { signal: AbortSignal.timeout(15_000) }).catch(() => null)
    const body = res?.ok ? ((await res.json().catch(() => null)) as { data?: Listing[] } | null) : null
    if (!Array.isArray(body?.data)) return known?.names ?? null
    const names = new Map(body.data.flatMap(model => (typeof model.id === 'string' ? [[model.id, typeof model.name === 'string' ? model.name : model.id] as const] : [])))
    lists.set(region, { names, readAt: now })
    return names
}

// "Anthropic: Claude Sonnet 5.5" reads "Claude Sonnet 5.5" next to a coworker's name.
export function shortModelName(id: string, names: Map<string, string> | null): string {
    const name = names?.get(id) ?? names?.get(id.split(':')[0]) ?? id.split('/').pop() ?? id
    return name.includes(': ') ? name.slice(name.indexOf(': ') + 2) : name
}

// Whether a route serves a model: the name before a routing suffix (`:nitro`) is enough.
export function routeServes(names: Map<string, string>, model: string): boolean {
    return names.has(model) || names.has(model.split(':')[0])
}
