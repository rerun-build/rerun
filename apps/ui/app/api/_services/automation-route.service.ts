import 'server-only'

import { ROUTE_MESSAGE_MAX_CHARS, routableRoutes, routeCriterion, routesFor, type AutomationRoute, type ReasoningEffort } from '@rerun/contracts'

import { coworkerSpaceId } from '@/app/api/_services/coworker-box.service'
import { routeMessage } from '@/lib/ai/route'
import { aiHelperOn } from '@/lib/workspace/ai-data.server'
import { getAgent as engineGetAgent, listConnections as engineListConnections } from '@/lib/engine/client'
import type { EngineConnection, EngineProvider } from '@/lib/engine/types'

export type RoutedAutomationModel = { connectionId: string | null; provider: EngineProvider | null; model: string | null; effort: ReasoningEffort | null; smartRoute: AutomationRoute }

// A routine or a trigger set on Smart routing is routed once, when it is saved, on its instruction: its
// runs then start on that pair without asking again. A route without a model of its own, one whose
// connection is not there, or no route at all leaves the pair empty, which follows the coworker.
export async function routeAutomation(conn: EngineConnection, engineAgentId: string, instruction: string): Promise<RoutedAutomationModel> {
    const [list, agent, spaceId] = await Promise.all([engineListConnections(conn), engineGetAgent(conn, engineAgentId), coworkerSpaceId(conn.workspaceId, engineAgentId)])
    const routes = list.routes.enabled ? routableRoutes(routesFor(agent.config.routes, spaceId, list.spaceRoutes, list.routes.routes)) : []
    const message = instruction.trim().slice(0, ROUTE_MESSAGE_MAX_CHARS)
    const routingOn = conn.workspaceId === undefined || (await aiHelperOn(conn.workspaceId, 'routing'))
    const answer = routingOn && routes.length && message ? await routeMessage({ message, routes: routes.map(route => ({ name: route.name, criterion: routeCriterion(route) })) }) : null
    const route = answer?.status === 'routed' ? routes.find(candidate => candidate.name === answer.route) : undefined
    if (!route) return { connectionId: null, provider: null, model: null, effort: null, smartRoute: { name: null } }
    const connection = route.pick ? list.connections.find(candidate => candidate.id === route.pick?.connectionId && candidate.connected) : undefined
    const pick = connection && route.pick ? { connectionId: connection.id, provider: connection.provider, model: route.pick.model } : { connectionId: null, provider: null, model: null }
    return { ...pick, effort: route.effort, smartRoute: { name: route.name } }
}

// `smartRouting`: the editor picked Smart routing, and the instruction is routed now, as it is saved.
export type SmartRoutingAsk = { smartRouting?: boolean }

export async function withAutomationRoute<Params extends { body?: string; kind?: string } & SmartRoutingAsk>(conn: EngineConnection, engineAgentId: string, { smartRouting, ...params }: Params): Promise<Omit<Params, 'smartRouting'>> {
    if (!smartRouting || params.kind === 'script' || !params.body?.trim()) return params
    return { ...params, ...(await routeAutomation(conn, engineAgentId, params.body)) }
}
