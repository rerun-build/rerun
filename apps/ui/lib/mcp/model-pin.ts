import { canonicalModelId, effortFor, providerSchema, reasoningEffortSchema, reasoningEffortsOf, type Provider, type ReasoningEffort } from '@rerun/contracts'

import type { BoxConnection } from '@/lib/engine/types'

// What a coworker, a scheduled task or a trigger is told to run on. All three null is "pick
// nothing": a coworker then follows the workspace default, an automation follows its coworker.
export type ModelPin = { connectionId: string | null; provider: Provider | null; model: string | null }

const FOLLOW: ModelPin = { connectionId: null, provider: null, model: null }

// On the Rerun connection of an organization's workspace, only the models the organization lets it
// pick: the hub refuses every call of the others.
export function connectionModels(connection: BoxConnection): string[] {
    const models = [...connection.models, ...connection.extraModels]
    if (!connection.organizationCatalog) return models
    const offered = new Set(connection.organizationCatalog.map(entry => entry.id))
    return models.filter(id => offered.has(id))
}

// The id as the connection spells it: a box written by an older build still lists a renamed model
// under its former id, and that spelling is the one its runs resolve.
export function servedModel(connection: BoxConnection, model: string): string | undefined {
    return connectionModels(connection).find(id => id === model || canonicalModelId(id, connection.provider) === canonicalModelId(model, connection.provider))
}

function describeConnection(connection: BoxConnection): string {
    return `${connection.id} ("${connection.name}", ${connection.provider}${connection.connected ? '' : ', not signed in'})`
}

export function describeConnections(connections: BoxConnection[]): string {
    return connections.length > 0 ? connections.map(describeConnection).join(', ') : 'none'
}

function targetConnection(args: Record<string, unknown>, connections: BoxConnection[], currentConnectionId: string | null | undefined): BoxConnection {
    const connectionId = typeof args.connectionId === 'string' ? args.connectionId : undefined
    const provider = typeof args.provider === 'string' ? args.provider : undefined
    const model = typeof args.model === 'string' ? args.model : undefined

    if (connectionId) {
        const connection = connections.find(entry => entry.id === connectionId)
        if (!connection) throw new Error(`Unknown AI connection "${connectionId}". This workspace has: ${describeConnections(connections)}.`)
        if (provider && provider !== connection.provider) throw new Error(`Connection "${connection.name}" is a ${connection.provider} connection, not ${provider}. Drop \`provider\` or pass a connection of that provider: ${describeConnections(connections)}.`)
        return connection
    }

    if (provider) {
        const parsed = providerSchema.safeParse(provider)
        if (!parsed.success) throw new Error(`Unknown provider "${provider}". Expected one of: ${providerSchema.options.join(', ')}`)
        const matches = connections.filter(entry => entry.provider === parsed.data)
        if (matches.length === 0) throw new Error(`This workspace has no ${provider} connection. It has: ${describeConnections(connections)}.`)
        // Picking one of them in silence is how a coworker ends up billed to the wrong account.
        if (matches.length > 1) throw new Error(`This workspace has several ${provider} connections, pass connectionId to say which: ${describeConnections(matches)}.`)
        return matches[0]
    }

    // A model alone keeps the connection already in use when it serves that model, and otherwise
    // only resolves when a single connection does.
    const current = connections.find(entry => entry.id === currentConnectionId)
    if (current && model && servedModel(current, model)) return current
    const serving = connections.filter(entry => model && servedModel(entry, model))
    if (serving.length === 1) return serving[0]
    if (serving.length === 0) throw new Error(`No AI connection of this workspace serves "${model}". Call list_ai_connections to read what each one offers.`)
    throw new Error(`Several AI connections serve "${model}", pass connectionId to say which: ${describeConnections(serving)}.`)
}

// Reads `connectionId`, `provider` and `model` as one decision and checks it against what the
// workspace really holds. Undefined when the call names none of the three, so a caller patching
// something else leaves the pin alone.
export function readModelPin(args: Record<string, unknown>, connections: BoxConnection[], currentConnectionId?: string | null): ModelPin | undefined {
    if (args.connectionId === undefined && args.provider === undefined && args.model === undefined) return undefined
    if (args.model === null) return FOLLOW
    if (typeof args.connectionId !== 'string' && typeof args.provider !== 'string' && typeof args.model !== 'string') return FOLLOW

    const connection = targetConnection(args, connections, currentConnectionId)
    if (!connection.connected) throw new Error(`Connection "${connection.name}" is not signed in, so nothing can run on it. The user reconnects it in AI providers.`)

    const offered = connectionModels(connection)
    if (typeof args.model !== 'string') {
        if (offered.length === 0) throw new Error(`Connection "${connection.name}" offers no model yet, pass \`model\`.`)
        return { connectionId: connection.id, provider: connection.provider, model: offered[0] }
    }

    const model = servedModel(connection, args.model)
    if (!model) throw new Error(`Connection "${connection.name}" does not serve "${args.model}". It serves: ${offered.join(', ') || 'nothing'}.`)
    return { connectionId: connection.id, provider: connection.provider, model }
}

// The model a reasoning effort is checked against: the one the pin names, or the one already running.
export type EffortTarget = { provider: Provider | null; model: string | null }

// Undefined when the call names no effort, null for the provider's own default.
export function parseEffort(value: unknown): ReasoningEffort | null | undefined {
    if (value === undefined || value === null) return value
    const parsed = reasoningEffortSchema.safeParse(value)
    if (!parsed.success) throw new Error(`Unknown effort "${String(value)}". Expected one of: ${reasoningEffortSchema.options.join(', ')}, or null for the provider's default.`)
    return parsed.data
}

export function checkEffort(effort: ReasoningEffort, target: EffortTarget): void {
    if (!target.model) throw new Error('An effort goes with a model of its own: pass connectionId and model with it.')
    const levels = reasoningEffortsOf(target.provider, target.model)
    if (levels.length === 0) throw new Error(`${target.model} takes no reasoning effort: leave effort out, or pass null.`)
    if (!levels.includes(effort)) throw new Error(`${target.model} does not take effort "${effort}". It takes: ${levels.join(', ')}.`)
}

// The effort written on a coworker. A new model named without an effort keeps the one it had, brought
// down to the deepest level the new model takes: left out, the engine would reset it to the default.
export function readEffort(args: Record<string, unknown>, pin: ModelPin | undefined, target: EffortTarget, current: ReasoningEffort | null): ReasoningEffort | null | undefined {
    const effort = parseEffort(args.effort)
    if (effort === undefined) return pin?.model ? effortFor(pin.provider, pin.model, current) : undefined
    if (effort !== null) checkEffort(effort, target)
    return effort
}
