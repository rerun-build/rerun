import { ROUTE_UNAVAILABLE, type RouteRequest, type RouteResponse } from '@rerun/contracts'

import { decide, type DecisionAnswer } from '@/lib/ai/decisions'

// No 'server-only': the routines' editor asks it from a server action, `scripts/route-bench` from a script.
// Which route of Smart routing a message belongs to, asked of a decision model (Jev). Paid by Rerun, once
// per conversation at most (see ROUTE_BOUNDARIES). The routes go as `r0`, `r1`… so a name a workspace
// typed never reaches the question as a key, and `other` lets the model say none of them fits.

export const ROUTE_MODEL = process.env.RERUN_ROUTE_MODEL ?? 'typesafe/jev-1.14'

// Below it the run takes the fallback model: a hesitant pick costs more than it saves when it sends a
// heavy task to a light model. Measured with `scripts/route-bench`: on 11/12/2026, jev-1.14 at 0.5 put 98.6% of 148 first
// messages in 7 languages on their route, and none of a heavy task on a lighter route.
const DEFAULT_THRESHOLD = 0.5
export const ROUTE_THRESHOLD = Number(process.env.RERUN_ROUTE_THRESHOLD) || DEFAULT_THRESHOLD

// The engine waits 2 s for the answer, then runs on the fallback model.
const ROUTE_TIMEOUT_MS = 1800

const OTHER = 'other'

const ROUTE_QUESTION_INSTRUCTIONS =
    '`message` is the first message a person sent to an AI coworker, in any language. Which kind of task does it ask for? Read what it asks the coworker to do, not the topic it mentions. When it fits none of the kinds, or several equally, answer `other`.'

const OTHER_CRITERION = 'The first message asks for something none of the other kinds describes: a greeting, small talk, or a task of another kind.'

function confidenceOf(answer: DecisionAnswer | undefined, key: string): number | null {
    const probability = answer?.probabilities?.[key]
    if (typeof probability === 'number' && Number.isFinite(probability)) return Math.min(1, Math.max(0, probability))
    return typeof answer?.confidence === 'number' ? Math.min(1, Math.max(0, answer.confidence)) : null
}

export async function routeMessage({ message, routes }: RouteRequest, timeoutMs = ROUTE_TIMEOUT_MS): Promise<RouteResponse> {
    if (!message.trim() || routes.length === 0) return ROUTE_UNAVAILABLE
    const criteria: Record<string, string> = Object.fromEntries(routes.map((route, index) => [`r${index}`, route.criterion]))
    criteria[OTHER] = OTHER_CRITERION
    const answers = await decide(ROUTE_MODEL, { message }, { route: { type: 'choice', instructions: ROUTE_QUESTION_INSTRUCTIONS, criteria } }, timeoutMs)
    const answer = answers?.route
    const key = typeof answer?.choice === 'string' ? answer.choice : null
    if (!key || !(key in criteria)) return ROUTE_UNAVAILABLE
    const confidence = confidenceOf(answer, key)
    if (key === OTHER) return { status: 'low-confidence', route: null, confidence }
    const route = routes[Number(key.slice(1))]?.name ?? null
    if (!route) return ROUTE_UNAVAILABLE
    return confidence !== null && confidence < ROUTE_THRESHOLD ? { status: 'low-confidence', route: null, confidence } : { status: 'routed', route, confidence }
}
