import { boxDefaultModelSchema, effortFor, isRecord, MAX_BOX_BACKUPS, MAX_MODEL_ROUTES, modelRouteSchema, providerSchema, RERUN_CONNECTION_ID, sameRoutePick, SELF_IMPROVEMENT_KEYS, TOOL_KEYS, verbositySchema, type BoxRoutes, type ModelRoute, type ReasoningEffort, type SpaceRoutes } from '@rerun/contracts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

import { getAgent as engineGetAgent, supportsAgentBackups, supportsAutomationEffort } from '@/lib/engine/client'
import type { BoxBackupModels, BoxConnection, BoxConnectionsList, BoxDefault, EngineAgentConfigPatch, EngineAgentDetail, EngineConnection } from '@/lib/engine/types'
import { asString, asSwitches } from '@/lib/mcp/args'
import { checkEffort, connectionModels, describeConnections, parseEffort, readEffort, readModelPin, servedModel, type EffortTarget, type ModelPin } from '@/lib/mcp/model-pin'

import { getWorkspaceConnection, NoEngineError } from '../workspace-engine.service'
import type { AccountToolContext } from './context'

// The model a call pins and the effort it asks for are read from the raw arguments by lib/mcp/model-pin.ts,
// where `null`, absent and a value each mean something else.

type ListConnections = AccountToolContext['listConnections']

// Safety and tone settings, read the same way whether they arrive at creation or on an
// update. Only the keys actually present end up in the patch: an absent key must stay absent
// or a PATCH would reset the rest of the config to its defaults.
export function readConfigPatch(args: Record<string, unknown>, pin: ModelPin | undefined): EngineAgentConfigPatch {
    const patch: EngineAgentConfigPatch = { ...pin }
    const verbosity = asString(args.verbosity)
    const tools = asSwitches(args.tools, 'tools', TOOL_KEYS)
    const selfImprovement = asSwitches(args.selfImprovement, 'selfImprovement', SELF_IMPROVEMENT_KEYS)

    if (verbosity !== undefined) {
        const parsed = verbositySchema.safeParse(verbosity)
        if (!parsed.success) throw new Error(`Unknown verbosity "${verbosity}". Expected one of: ${verbositySchema.options.join(', ')}`)
        patch.verbosity = parsed.data
    }
    if (tools !== undefined) patch.tools = tools
    if (selfImprovement !== undefined) patch.selfImprovement = selfImprovement
    return patch
}

export function namesModelPin(args: Record<string, unknown>): boolean {
    return args.connectionId !== undefined || args.provider !== undefined || args.model !== undefined
}

// A workspace that has not claimed its machine yet has no connection to check a pin against, and
// the coworker being created is what claims it: the pair is then written as asked.
function unverifiedModelPin(args: Record<string, unknown>): ModelPin {
    const provider = asString(args.provider)
    const parsed = provider === undefined ? null : providerSchema.safeParse(provider)
    if (parsed && !parsed.success) throw new Error(`Unknown provider "${provider}". Expected one of: ${providerSchema.options.join(', ')}`)
    return { connectionId: asString(args.connectionId) ?? null, provider: parsed?.data ?? null, model: asString(args.model) ?? null }
}

export type NewAgentModelPin = { pin: ModelPin; verified: boolean }

export async function newAgentModelPin(workspaceId: number, args: Record<string, unknown>, listConnections: ListConnections): Promise<NewAgentModelPin | undefined> {
    if (!namesModelPin(args)) return undefined
    let conn: EngineConnection
    try {
        conn = await getWorkspaceConnection(workspaceId)
    } catch (err) {
        if (err instanceof NoEngineError) return { pin: unverifiedModelPin(args), verified: false }
        throw err
    }
    const pin = readModelPin(args, (await listConnections(conn)).connections)
    return pin ? { pin, verified: true } : undefined
}

// With no machine to check the pair against, the effort is written as asked: a run brings it down to
// what its model takes.
export function newAgentEffort(args: Record<string, unknown>, named: NewAgentModelPin | undefined): ReasoningEffort | null | undefined {
    if (named && !named.verified) return parseEffort(args.effort)
    return readEffort(args, named?.pin, { provider: named?.pin.provider ?? null, model: named?.pin.model ?? null }, null)
}

export type CheckedModelPin = { pin: ModelPin; connections: BoxConnection[] }

// The pin of an existing coworker, or of one of its automations. The connection the coworker runs
// on today is only read when the call names a model and nothing else, which is the one case where
// it decides the answer.
export async function checkedModelPin(conn: EngineConnection, engineAgentId: string, args: Record<string, unknown>, listConnections: ListConnections, agent?: EngineAgentDetail | null): Promise<CheckedModelPin | undefined> {
    if (!namesModelPin(args)) return undefined
    const { connections } = await listConnections(conn)
    const modelAlone = typeof args.model === 'string' && typeof args.connectionId !== 'string' && typeof args.provider !== 'string'
    const current = modelAlone ? (agent ?? (await engineGetAgent(conn, engineAgentId))).resolvedConnectionId : null
    const pin = readModelPin(args, connections, current)
    return pin ? { pin, connections } : undefined
}

// What the coworker runs on once the box has resolved its config, which is the only honest answer
// to "did the change take": a pin can be written and still lose to something else.
// `effort` is the level a conversation that picks none runs at, worked out as the engine's `runEffort`
// does: the saved one goes only with the model it was saved for.
export function projectRunsOn(detail: EngineAgentDetail, connections: BoxConnection[]) {
    const provider = detail.resolvedProvider ?? detail.config.provider
    const model = detail.resolvedModel ?? detail.config.model
    return {
        connectionId: detail.resolvedConnectionId,
        connectionName: connections.find(connection => connection.id === detail.resolvedConnectionId)?.name ?? null,
        provider,
        model,
        effort: effortFor(provider, model, model === detail.config.model ? detail.config.effort : null),
        followsWorkspaceDefault: detail.config.model === null,
    }
}

const backupChainSchema = z.array(boxDefaultModelSchema).max(MAX_BOX_BACKUPS)

// A chain of backups as a tool passes it: the connection ids of list_ai_connections with a model each,
// in order. The engine checks each pair against its connections.
export function readBackupChain(value: unknown, field = 'backups'): BoxDefault[] {
    const parsed = backupChainSchema.safeParse(value)
    if (!parsed.success) throw new Error(`${field} must be a list of up to ${MAX_BOX_BACKUPS} { connectionId, model } pairs from list_ai_connections, tried in that order.`)
    return parsed.data
}

// `backups` of update_agent, read by presence: null follows the workspace chain again, [] keeps none.
// Checked here with the engine's rules, before the call renames or moves anything.
export async function readCoworkerBackups(conn: EngineConnection, args: Record<string, unknown>, listConnections: ListConnections): Promise<BoxDefault[] | null | undefined> {
    if (!('backups' in args)) return undefined
    if (!(await supportsAgentBackups(conn))) throw new Error('This workspace runs an engine too old to keep backup models per coworker: update it first, or set the workspace chain with set_backup_models.')
    if (args.backups === null) return null
    return checkedBackupChain(readBackupChain(args.backups), (await listConnections(conn)).connections)
}

function checkedBackupChain(chain: BoxDefault[], connections: BoxConnection[]): BoxDefault[] {
    const seen = new Set<string>()
    return chain.map(({ connectionId, model }) => {
        if (connectionId === RERUN_CONNECTION_ID) throw new Error(`"${RERUN_CONNECTION_ID}" is never a backup: its credit is the workspace switch that comes after the chain.`)
        const connection = connections.find(entry => entry.id === connectionId)
        if (!connection) throw new Error(`Unknown AI connection "${connectionId}". This workspace has: ${describeConnections(connections)}.`)
        const served = servedModel(connection, model)
        if (!served) throw new Error(`Connection "${connection.name}" does not serve "${model}". It serves: ${connectionModels(connection).join(', ') || 'nothing'}.`)
        const key = `${connectionId}\n${served}`
        if (seen.has(key)) throw new Error(`${served} on "${connection.name}" is listed twice: each backup appears once.`)
        seen.add(key)
        return { connectionId, model: served }
    })
}

function backupChainView(chain: readonly BoxDefault[], connections: BoxConnection[]) {
    return chain.map(step => ({ connectionId: step.connectionId, connectionName: connections.find(connection => connection.id === step.connectionId)?.name ?? null, model: step.model }))
}

export function workspaceBackupsView(backups: BoxBackupModels, connections: BoxConnection[]) {
    return { chain: backupChainView(backups.backups, connections), creditLastResort: backups.rerunCreditLastResort }
}

// The workspace's routes as the tools show them: each pick with the name of its connection, null for
// the fallback model.
function routesView(routes: readonly ModelRoute[], connections: BoxConnection[]) {
    return routes.map(route => ({
        id: route.id,
        name: route.name,
        description: route.description,
        examples: route.examples,
        connectionId: route.pick?.connectionId ?? null,
        connectionName: connections.find(connection => connection.id === route.pick?.connectionId)?.name ?? null,
        model: route.pick?.model ?? null,
        effort: route.effort,
    }))
}

// `boxes`: the Boxes with routes of their own, which their coworkers pick from instead of the
// workspace's. A Box left out follows the workspace's.
export function routingView(routing: BoxRoutes, connections: BoxConnection[], boxes: { id: string; name: string }[], spaceRoutes: SpaceRoutes) {
    return {
        enabled: routing.enabled,
        routes: routesView(routing.routes, connections),
        boxes: boxes.filter(box => spaceRoutes[box.id]).map(box => ({ boxId: box.id, boxName: box.name, routes: routesView(spaceRoutes[box.id] ?? [], connections) })),
    }
}

function issueOf(error: z.ZodError): string {
    const issue = error.issues[0]
    if (!issue) return 'is not a valid route'
    return issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message
}

// A route without a model of its own runs on the fallback model, which differs from one coworker to the
// next: its level is not checked against a model, each run brings it down to what its model takes.
function fallbackRouteEffort(value: unknown, existing: ModelRoute | undefined): ReasoningEffort | null {
    const asked = parseEffort(value)
    return asked === undefined ? (existing?.effort ?? null) : asked
}

// `routes` of set_model_routes: the whole list, in order. A route keeps its id to be changed, and comes
// without one to be added. A pick the saved list already holds goes through as it is, like on the engine,
// so a connection signed out since leaves the rest of the list editable.
export function readRoutes(value: unknown, saved: BoxRoutes, connections: BoxConnection[]): ModelRoute[] {
    if (!Array.isArray(value) || !value.every(isRecord)) throw new Error('routes must be a list of { name, description, connectionId, model } objects, with the connections of list_ai_connections.')
    if (value.length > MAX_MODEL_ROUTES) throw new Error(`A workspace holds up to ${MAX_MODEL_ROUTES} routes, ${value.length} were passed.`)
    const passedIds = new Set<string>()
    const routes = value.map((args, index) => {
        const id = asString(args.id)
        const existing = id ? saved.routes.find(route => route.id === id) : undefined
        if (id && !existing) throw new Error(`routes.${index}: no route has the id "${id}". Leave id out to add a route; list_ai_connections gives the ids of the saved ones.`)
        if (id && passedIds.has(id)) throw new Error(`routes.${index}: the id "${id}" is passed twice: each saved route appears once, a new one goes without an id.`)
        if (id) passedIds.add(id)
        const named = { connectionId: args.connectionId, model: args.model }
        const kept = existing?.pick && named.connectionId === existing.pick.connectionId && named.model === existing.pick.model ? existing.pick : undefined
        const pin = kept ? undefined : readModelPin(named, connections)
        const pick = kept ?? (pin?.connectionId && pin.model ? { connectionId: pin.connectionId, model: pin.model } : null)
        const provider = connections.find(connection => connection.id === pick?.connectionId)?.provider ?? null
        const effort = pick ? readEffort(args, { connectionId: pick.connectionId, provider, model: pick.model }, { provider, model: pick.model }, sameRoutePick(existing?.pick ?? null, pick) ? (existing?.effort ?? null) : null) : fallbackRouteEffort(args.effort, existing)
        const route = modelRouteSchema.safeParse({ id: existing?.id ?? randomUUID(), name: args.name, description: args.description, examples: args.examples ?? existing?.examples ?? [], pick, effort: effort ?? null, template: existing?.template ?? null })
        if (!route.success) throw new Error(`routes.${index} ${issueOf(route.error)}`)
        return route.data
    })
    const names = routes.map(route => route.name.toLowerCase())
    const twice = routes.find((route, index) => names.indexOf(route.name.toLowerCase()) !== index)
    if (twice) throw new Error(`Two routes are named "${twice.name}": each route has a name of its own.`)
    return routes
}

// The chain the coworker's runs really move along once their subscription is out: its own, or the
// workspace's it follows. The Rerun credit is the workspace's switch either way.
export function coworkerBackupsView(detail: EngineAgentDetail, list: BoxConnectionsList) {
    const own = detail.config.backups
    return { followsWorkspace: own === null, chain: backupChainView(own ?? list.backups.backups, list.connections), creditLastResort: list.backups.rerunCreditLastResort }
}

// The effort a scheduled task or a trigger keeps, checked against the model it will run: the one the
// call pins, else the one it already has, else its coworker's. Left out, the engine keeps what it had.
export async function automationEffort(conn: EngineConnection, engineAgentId: string, args: Record<string, unknown>, pin: ModelPin | undefined, current: () => Promise<EffortTarget | null>): Promise<ReasoningEffort | null | undefined> {
    const effort = parseEffort(args.effort)
    if (!effort) return effort
    if (!(await supportsAutomationEffort(conn))) throw new Error('This workspace runs an engine too old to keep an effort on a scheduled task or a trigger: update it first.')
    const own = pin ?? (await current())
    if (own?.model) {
        checkEffort(effort, own)
    } else {
        const agent = await engineGetAgent(conn, engineAgentId)
        checkEffort(effort, { provider: agent.resolvedProvider, model: agent.resolvedModel })
    }
    return effort
}

// The model a coworker's effort is checked against: the one the call pins, else the one it pinned
// before. One that follows the workspace default has none, and takes no effort of its own.
export function coworkerEffortTarget(pin: ModelPin | undefined, agent: EngineAgentDetail): EffortTarget {
    if (pin) return { provider: pin.provider, model: pin.model }
    return { provider: agent.config.provider ?? agent.resolvedProvider, model: agent.config.model }
}
