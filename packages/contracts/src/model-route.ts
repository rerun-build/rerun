import { z } from 'zod'
import { reasoningEffortSchema } from './reasoning-effort.js'

// Smart routing: the kinds of task a coworker tells apart, each with the model it runs on. A decision
// model reads the first message of a conversation (or a routine's instruction) and picks one route;
// the model then stays the same until the prompt cache is empty anyway (see `ROUTE_BOUNDARIES`).

export const MAX_MODEL_ROUTES = 6
export const MAX_ROUTE_EXAMPLES = 5
export const MAX_ROUTE_EXAMPLE_CHARS = 200

export const modelRouteSchema = z.object({
    id: z.string().min(1).max(64),
    name: z.string().trim().min(1).max(60),
    // Completes "The first message…": the sentence the decision model reads. Empty while someone is still
    // writing it: such a route is never offered (see `routableRoutes`).
    description: z.string().trim().max(400),
    examples: z.array(z.string().trim().min(1).max(MAX_ROUTE_EXAMPLE_CHARS)).max(MAX_ROUTE_EXAMPLES).default([]),
    // Null runs the route on the fallback model: the coworker's own, or the workspace default.
    pick: z.object({ connectionId: z.string(), model: z.string() }).nullable().default(null),
    effort: reasoningEffortSchema.nullable().default(null),
    // The ready-made route it was made from, so the app does not offer it twice.
    template: z.string().max(40).nullable().default(null),
})
export type ModelRoute = z.infer<typeof modelRouteSchema>

export const modelRouteListSchema = z
    .array(modelRouteSchema)
    .max(MAX_MODEL_ROUTES)
    .refine(routes => new Set(routes.map(route => route.name.toLowerCase())).size === routes.length, 'two routes share a name')

// The workspace's routes. Its switch off, the routes stay saved and every run keeps its own model.
export const boxRoutesSchema = z.object({
    enabled: z.boolean().default(false),
    routes: modelRouteListSchema.default([]),
})
export type BoxRoutes = z.infer<typeof boxRoutesSchema>
export const NO_BOX_ROUTES: BoxRoutes = { enabled: false, routes: [] }

// The routes of each Box that has its own, keyed by the Box's id. A Box missing from it follows the
// workspace's routes; the workspace's switch decides for every Box.
export const spaceRoutesSchema = z.record(z.string(), modelRouteListSchema)
export type SpaceRoutes = z.infer<typeof spaceRoutesSchema>
export const NO_SPACE_ROUTES: SpaceRoutes = {}

// PUT /connections/space-routes/:spaceId on the engine. Null sends the Box back to the workspace's routes.
export const spaceRoutesWriteSchema = z.object({ routes: modelRouteListSchema.nullable() })
export type SpaceRoutesWrite = z.infer<typeof spaceRoutesWriteSchema>

// The routes of every Box once one of them has its own list, or follows the workspace's again (null).
export function withSpaceRoutes(spaces: SpaceRoutes, spaceId: string, routes: ModelRoute[] | null): SpaceRoutes {
    const others = Object.fromEntries(Object.entries(spaces).filter(([id]) => id !== spaceId))
    return routes ? { ...others, [spaceId]: routes } : others
}

// The routes a coworker picks from: its own, else its Box's, else the workspace's.
export function routesFor(own: readonly ModelRoute[] | null | undefined, spaceId: string | null | undefined, spaces: SpaceRoutes, workspace: readonly ModelRoute[]): readonly ModelRoute[] {
    return own ?? (spaceId ? spaces[spaceId] : undefined) ?? workspace
}

// Two picks of the same connection and model. A null pick (the fallback model) matches nothing.
export const sameRoutePick = (a: ModelRoute['pick'], b: ModelRoute['pick']) => !!a && !!b && a.connectionId === b.connectionId && a.model === b.model

// The routes a message can be sent to: one without its sentence yet is skipped.
export function routableRoutes<Route extends Pick<ModelRoute, 'description'>>(routes: readonly Route[]): Route[] {
    return routes.filter(route => route.description.trim().length > 0)
}

// What the decision model reads for a route: the description completing "The first message…", with
// the examples quoted after it.
export function routeCriterion(route: Pick<ModelRoute, 'description' | 'examples'>): string {
    const sentence = `The first message ${route.description.trim().replace(/\.$/, '')}.`
    const examples = route.examples.map(example => example.trim()).filter(Boolean)
    return examples.length ? `${sentence} For example: ${examples.map(example => `"${example}"`).join(', ')}.` : sentence
}

// The first message of a conversation is the only text read, cut to this length.
export const ROUTE_MESSAGE_MAX_CHARS = 4000

// POST /api/route on the hub.
export const routeRequestSchema = z.object({
    message: z.string().min(1).max(ROUTE_MESSAGE_MAX_CHARS),
    routes: z.array(z.object({ name: z.string().min(1), criterion: z.string().min(1) })).min(1).max(MAX_MODEL_ROUTES),
})
export type RouteRequest = z.infer<typeof routeRequestSchema>

// `routed`: `route` names one of the routes sent. `low-confidence`: the model hesitated, the run takes
// the fallback model. `unavailable`: no answer (no key, a timeout, an error), the fallback as well.
export const routeResponseSchema = z.object({
    status: z.enum(['routed', 'low-confidence', 'unavailable']),
    route: z.string().nullable(),
    confidence: z.number().min(0).max(1).nullable(),
})
export type RouteResponse = z.infer<typeof routeResponseSchema>
export const ROUTE_UNAVAILABLE: RouteResponse = { status: 'unavailable', route: null, confidence: null }

// A routine or a trigger set on Smart routing: the route its instruction was given when it was saved,
// null when it took the coworker's model. Its pair (`connectionId`, `model`, `effort`) is that route's,
// frozen until someone saves it again: nothing is asked again at each run.
export const automationRouteSchema = z.object({ name: z.string().nullable() })
export type AutomationRoute = z.infer<typeof automationRouteSchema>

export function asAutomationRoute(value: unknown): AutomationRoute | null {
    const parsed = automationRouteSchema.safeParse(value)
    return parsed.success ? parsed.data : null
}

type AutomationModelWrite = { connectionId?: string | null; model?: string | null; smartRoute?: AutomationRoute | null }

// What a write leaves of an automation's route: the one it names, none when it picks a pair by hand
// (an agent's own tool, the API), the one it had otherwise.
export function keptAutomationRoute(input: AutomationModelWrite, existing: { smartRoute: AutomationRoute | null } | null): AutomationRoute | null {
    if (input.smartRoute !== undefined) return input.smartRoute
    if (input.connectionId !== undefined || input.model !== undefined) return null
    return existing?.smartRoute ?? null
}

// Why a route was picked when it was: the moments the prompt cache is empty anyway, so changing the
// model costs nothing. Between two of them the route of a conversation never moves.
export const ROUTE_BOUNDARIES = ['first-message', 'compaction', 'idle'] as const
export const routeBoundarySchema = z.enum(ROUTE_BOUNDARIES)
export type RouteBoundary = z.infer<typeof routeBoundarySchema>

// The chat part that marks where a conversation took a route, stored next to the message like a
// backup switch so the model never reads it back.
export const ROUTE_PART = 'data-route'
export const ROUTE_ENTRY = 'route'

export const routeChoiceSchema = z.object({
    // Null when the run took the fallback model (`status` says why).
    name: z.string().nullable(),
    status: routeResponseSchema.shape.status,
    boundary: routeBoundarySchema,
    connectionId: z.string(),
    provider: z.string(),
    model: z.string(),
    effort: reasoningEffortSchema.nullable(),
    confidence: z.number().min(0).max(1).nullable(),
    // The sentence the route was picked on, as it read then.
    criterion: z.string().nullable(),
})
export type RouteChoice = z.infer<typeof routeChoiceSchema>

const routeEntrySchema = routeChoiceSchema.extend({ type: z.literal(ROUTE_ENTRY) })

export function routeEntry(choice: RouteChoice): z.infer<typeof routeEntrySchema> {
    return { type: ROUTE_ENTRY, ...choice }
}

// The choice alone: the schema leaves the tag out.
export function readRouteEntry(value: unknown): RouteChoice | null {
    const parsed = routeEntrySchema.safeParse(value)
    return parsed.success ? routeChoiceSchema.parse(parsed.data) : null
}
