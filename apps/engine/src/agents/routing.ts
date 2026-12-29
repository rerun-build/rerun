import { ROUTE_MESSAGE_MAX_CHARS, ROUTE_UNAVAILABLE, routeChoiceSchema, routableRoutes, routeCriterion, routesFor, routeResponseSchema, type ModelRoute, type RouteBoundary, type Provider, type ReasoningEffort, type RouteChoice, type RouteResponse } from '@rerun/contracts'
import { z } from 'zod'
import { agentSpaceId } from '../brain/boxes.js'
import { readBoxRoutes, readSpaceRoutes } from '../connections/routes.js'
import { findConnection } from '../connections/registry.js'
import { getLatestCheckpoint } from '../db/repos/checkpoints.js'
import { lastMessage } from '../db/repos/messages.js'
import { getSession, setSessionRoute } from '../db/repos/sessions.js'
import { logger } from '../lib/logger.js'
import { HUB_ROUTES, hubLinked, hubRead, type HubCaller } from '../runtime/hub-fetch.js'
import { isUsable } from './availability.js'
import type { ModelOverride } from './providers.js'
import type { LoadedAgent } from './types.js'
import { chatCacheLifetimeMs } from './chat-cache-ttl.js'

// Smart routing: a coworker that has it picks one of its routes per conversation, on the person's
// message, and keeps it until the prompt cache is empty anyway. Changing the model (or the effort)
// with a warm cache makes the provider read the whole conversation again at full price, which costs
// more than a lighter model saves over a few steps. So the route only moves at a boundary:
// - the first message of a conversation;
// - the first message after a compaction, which rewrote the history;
// - the first message after a pause longer than the cache keeps the conversation.

// The hub answers in ~210 ms; past this the run takes its fallback model.
const ROUTE_TIMEOUT_MS = 2000


const storedRouteSchema = routeChoiceSchema.extend({ routedAt: z.string() })
type StoredRoute = z.infer<typeof storedRouteSchema>

function readStoredRoute(json: string | null | undefined): StoredRoute | null {
    if (!json) return null
    try {
        const parsed = storedRouteSchema.safeParse(JSON.parse(json))
        return parsed.success ? parsed.data : null
    } catch {
        return null
    }
}

// The routes a coworker follows while the workspace's switch is on: its own list when it has one, its
// Box's when that Box has its own, the workspace's otherwise. None while the switch is off.
async function routesOf(agent: LoadedAgent): Promise<ModelRoute[]> {
    const box = await readBoxRoutes()
    if (!box.enabled) return []
    if (agent.config.routes) return routableRoutes(agent.config.routes)
    const [spaces, spaceId] = await Promise.all([readSpaceRoutes(), agentSpaceId(agent.id)])
    return routableRoutes(routesFor(null, spaceId, spaces, box.routes))
}

// The routes a run of this coworker picks from: none when it is not on Smart routing.
async function activeRoutes(agent: LoadedAgent): Promise<ModelRoute[]> {
    return agent.config.smartRouting ? routesOf(agent) : []
}

// The routes a coworker may hand a delegated task to: the workspace's switch decides, whether or not the
// coworker itself is on Smart routing.
export const delegationRoutes = routesOf

// Null when the conversation keeps the route it holds. A conversation that ran before its coworker was
// put on Smart routing holds none, and only routes once its cache is gone: switching now would throw
// away the cache it has. A compaction counts from the turn after it, whose history is the short summary
// the compaction left, read once without cache whatever the model.
async function routeBoundary(agentId: string, sessionId: string, stored: StoredRoute | null, now = Date.now()): Promise<RouteBoundary | null> {
    const last = await lastMessage(agentId, sessionId)
    if (!last || (!stored && last.role === 'user')) return 'first-message'
    if (now - Date.parse(last.createdAt) > chatCacheLifetimeMs(agentId, sessionId)) return 'idle'
    const checkpoint = stored ? await getLatestCheckpoint(agentId, sessionId) : null
    if (stored && checkpoint && checkpoint.createdAt > stored.routedAt) return 'compaction'
    return null
}

// What the hub's decision model makes of the message. Never throws: no hub, a hub that predates the
// route, a timeout or an answer of another shape all come back `unavailable`.
async function routeWithHub(caller: HubCaller, message: string, routes: readonly ModelRoute[], signal?: AbortSignal): Promise<RouteResponse> {
    const text = message.trim().slice(0, ROUTE_MESSAGE_MAX_CHARS)
    if (!hubLinked() || !text || routes.length === 0) return ROUTE_UNAVAILABLE
    const request = { message: text, routes: routes.map(route => ({ name: route.name, criterion: routeCriterion(route) })) }
    try {
        const answer = await hubRead(HUB_ROUTES.route, { method: 'POST', body: JSON.stringify(request) }, { caller, timeoutMs: ROUTE_TIMEOUT_MS, signal }, async res => (res.ok ? routeResponseSchema.safeParse(await res.json()) : null))
        const parsed = answer?.value
        return parsed?.success ? parsed.data : ROUTE_UNAVAILABLE
    } catch (err) {
        if (signal?.aborted) throw err
        logger.debug({ agent: caller.id, err }, 'routing unavailable')
        return ROUTE_UNAVAILABLE
    }
}

// The model a route runs on: its own when its connection serves it, the coworker's otherwise. A route
// without a model of its own still brings its effort.
type RoutedModel = { connectionId: string; provider: Provider; model: string; effort: ReasoningEffort | null }

// A route's own model, when the connection it names is there and serves it.
export async function usableRoutePick(pick: NonNullable<ModelRoute['pick']>): Promise<Omit<RoutedModel, 'effort'> | null> {
    const connection = await findConnection(pick.connectionId)
    return connection && isUsable(connection, pick.model) ? { connectionId: connection.id, provider: connection.config.provider, model: pick.model } : null
}

async function modelOfRoute(agent: LoadedAgent, route: ModelRoute | undefined): Promise<RoutedModel> {
    const fallback = { connectionId: agent.resolved.connection?.id ?? agent.config.connectionId ?? '', provider: agent.resolved.provider, model: agent.resolved.model }
    if (!route) return { ...fallback, effort: null }
    if (!route.pick) return { ...fallback, effort: route.effort }
    const pick = await usableRoutePick(route.pick)
    return pick ? { ...pick, effort: route.effort } : { ...fallback, effort: null }
}

const routeOverride = (choice: RouteChoice): ModelOverride => ({ connectionId: choice.connectionId || undefined, model: choice.model, effort: choice.effort ?? undefined })

async function stillUsable(choice: RouteChoice): Promise<boolean> {
    const connection = await findConnection(choice.connectionId)
    return !!connection && isUsable(connection, choice.model)
}

// The route a turn runs on, and whether the conversation shows the line that says so: on its first
// message, and at a later boundary only when the model or the effort moved.
export type RoutedTurn = { choice: RouteChoice; override: ModelOverride; announce: boolean }

export type RouteTurnInput = { agent: LoadedAgent; sessionId: string; message: string; signal?: AbortSignal; now?: number }

// Null when the turn is not routed at all: a coworker off Smart routing, no route, or a conversation that
// never routed and is not at a boundary. Those runs keep their model exactly as before.
export async function routeTurn({ agent, sessionId, message, signal, now = Date.now() }: RouteTurnInput): Promise<RoutedTurn | null> {
    const routes = await activeRoutes(agent)
    if (routes.length === 0) return null
    const session = await getSession(agent.id, sessionId)
    const stored = readStoredRoute(session?.routeJson)
    const boundary = await routeBoundary(agent.id, sessionId, stored, now)
    // A route whose connection went away since takes the coworker's model until the next boundary.
    if (!boundary) return stored && (await stillUsable(stored)) ? { choice: stored, override: routeOverride(stored), announce: false } : null

    const answer = await routeWithHub(agent, message, routes, signal)
    const route = answer.status === 'routed' ? routes.find(candidate => candidate.name === answer.route) : undefined
    const model = await modelOfRoute(agent, route)
    const choice: RouteChoice = { name: route?.name ?? null, status: route ? 'routed' : answer.status === 'routed' ? 'unavailable' : answer.status, boundary, ...model, confidence: answer.confidence, criterion: route ? routeCriterion(route) : null }
    await setSessionRoute(agent.id, sessionId, JSON.stringify({ ...choice, routedAt: new Date(now).toISOString() } satisfies StoredRoute)).catch(err => logger.warn({ err, agent: agent.id, session: sessionId }, 'storing the route of the conversation failed'))
    const moved = !stored || stored.name !== choice.name || stored.model !== choice.model || stored.connectionId !== choice.connectionId || stored.effort !== choice.effort
    logger.info({ agent: agent.id, session: sessionId, boundary, route: choice.name, status: choice.status, confidence: choice.confidence, model: choice.model }, 'conversation routed')
    return { choice, override: routeOverride(choice), announce: boundary === 'first-message' || moved }
}
