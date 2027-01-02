import { FOREMAN_HUB_TOKEN_HEADER, RUN_PERSON_HEADER } from '@rerun/contracts'
import type { LoadedAgent } from '../agents/types.js'
import { env } from '../config/env.js'

export const HUB_ROUTES = {
    hub: '/api/hub',
    engineWebhook: '/api/webhooks/engine',
    enginePair: '/api/engines/pair',
    engineBrand: '/api/engines/brand',
    engineDataKey: '/api/engines/data-key',
    engineMcpRefresh: '/api/engines/mcp-refresh',
    enginePerson: '/api/engines/person',
    engineTerminal: '/api/engines/terminal',
    checkinBrief: '/api/foreman/checkin-brief',
    checkinTriage: '/api/foreman/triage',
    paidData: '/api/paid-data',
    paidDataEstimate: '/api/paid-data/estimate',
    paidDataTask: '/api/paid-data/task',
    search: '/api/search',
    fetch: '/api/fetch',
    screen: '/api/screen',
    route: '/api/route',
    embed: '/api/embed',
    llm: '/api/llm',
    llmModels: '/api/llm/models',
    meetings: '/api/meetings',
    meetingTranscription: '/api/llm/audio/transcriptions',
} as const

export type HubRoute = (typeof HUB_ROUTES)[keyof typeof HUB_ROUTES]

export type HubCaller = Pick<LoadedAgent, 'id' | 'brief' | 'hubToken' | 'personId'>

// The person a run speaks for, as the hub signed it: in the foreman's brief, or handed to any agent
// with its run.
export function runHubToken(caller: HubCaller): string | undefined {
    return caller.hubToken ?? caller.brief?.hubToken
}

// The engine key alone does not prove a call comes from the foreman, nor whom a run speaks for, so a
// run hands back the token the hub signed for it. One without a token names its person, unsigned: the
// hub only narrows the run to them.
export function hubCallerHeaders(caller: HubCaller): Record<string, string> {
    const hubToken = runHubToken(caller)
    if (hubToken) return { 'x-rerun-agent': caller.id, [FOREMAN_HUB_TOKEN_HEADER]: hubToken }
    return { 'x-rerun-agent': caller.id, ...(caller.personId ? { [RUN_PERSON_HEADER]: caller.personId } : {}) }
}

export function hubBaseUrl(): string | null {
    const hub = env().RERUN_HUB_BASE_URL
    return hub ? hub.replace(/\/$/, '') : null
}

export function hubLinked(): boolean {
    return Boolean(hubBaseUrl() && env().RERUN_API_KEY)
}

export type HubRequestInit = Omit<RequestInit, 'headers' | 'signal'> & { headers?: Record<string, string> }

export type HubFetchOptions = { caller?: HubCaller; timeoutMs: number; signal?: AbortSignal }

// Null when the engine is not linked to a hub. The timeout runs until `read` is done with the body, so
// a hub that sends its headers and then stalls cannot hold the caller; a timer rather than
// `AbortSignal.timeout`, which a test's fake clock cannot move.
export async function hubRead<T>(route: HubRoute, init: HubRequestInit, { caller, timeoutMs, signal }: HubFetchOptions, read: (res: Response) => Promise<T>): Promise<{ value: T } | null> {
    const base = hubBaseUrl()
    const key = env().RERUN_API_KEY
    if (!base || !key) return null
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), timeoutMs)
    try {
        const res = await fetch(`${base}${route}`, {
            ...init,
            headers: {
                ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
                Authorization: `Bearer ${key}`,
                ...(caller ? hubCallerHeaders(caller) : {}),
                ...init.headers,
            },
            signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
        })
        return { value: await read(res) }
    } finally {
        clearTimeout(timer)
    }
}

// For a caller that only looks at the status: the timeout covers the request until the headers.
export async function hubFetch(route: HubRoute, init: HubRequestInit, options: HubFetchOptions): Promise<Response | null> {
    return (await hubRead(route, init, options, async res => res))?.value ?? null
}
