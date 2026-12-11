import { enabledModels } from '@/lib/engine/ai-sources'
import { modelPower } from '@/lib/engine/models'
import type { BoxConnection, BoxDefault } from '@/lib/engine/types'

// The kinds of task offered when a route is added. A route on the default model would do what "Anything
// else" already does, so each one moves to a lighter model (short, safe work, to save) or to a stronger
// one (where quality pays). Each is a concrete kind of task: Jev tells those apart, not "complexity".
export const ROUTE_TEMPLATES = [
    { key: 'quick', weight: 'light' },
    { key: 'rewrite', weight: 'light' },
    { key: 'summaries', weight: 'light' },
    { key: 'digests', weight: 'light' },
    { key: 'inbox', weight: 'light' },
    { key: 'code', weight: 'strong' },
    { key: 'planning', weight: 'strong' },
    { key: 'analysis', weight: 'strong' },
    { key: 'clients', weight: 'strong' },
] as const

export type RouteWeight = (typeof ROUTE_TEMPLATES)[number]['weight']
export type RouteTemplateKey = (typeof ROUTE_TEMPLATES)[number]['key']

// The lightest or the strongest model the default connection serves, null when it is not lighter (or
// stronger) than the default model: a template of that weight then runs on the default model. Only the
// models the catalogue rates count: an unrated one (a custom endpoint's) could be either.
export function weightedPick(connections: BoxConnection[], current: BoxDefault, weight: RouteWeight): BoxDefault | null {
    const source = connections.find(c => c.id === current.connectionId)
    if (!source) return null
    const rated = enabledModels(source).filter((m): m is typeof m & { power: number } => typeof m.power === 'number')
    const defaultPower = rated.find(m => m.id === current.model)?.power ?? modelPower(current.model)
    if (defaultPower === undefined || rated.length === 0) return null
    const byPower = [...rated].sort((a, b) => a.power - b.power)
    const model = weight === 'light' ? byPower[0] : byPower.at(-1)!
    const moves = weight === 'light' ? model.power < defaultPower : model.power > defaultPower
    return moves ? { connectionId: source.id, model: model.id } : null
}
