import { vi } from 'vitest'

export type MicrosoftCall = { method: string; url: string; body: unknown; token: string | null }
export type MicrosoftAnswer = { status?: number; json?: unknown }

function bodyOf(init: RequestInit | undefined): unknown {
    if (init?.body instanceof URLSearchParams) return Object.fromEntries(init.body)
    return typeof init?.body === 'string' ? JSON.parse(init.body) : (init?.body ?? null)
}

/**
 * Microsoft as the Teams code calls it, over a stubbed fetch: every call is kept, a token request gets a token,
 * and anything else what `answer` says, or an empty success.
 */
export function fakeMicrosoft(answer: (call: MicrosoftCall) => MicrosoftAnswer | undefined = () => undefined) {
    vi.stubEnv('RERUN_TEAMS_CLIENT_ID', 'rerun-app')
    vi.stubEnv('RERUN_TEAMS_CLIENT_SECRET', 'rerun-secret')
    vi.stubEnv('RERUN_TEAMS_TENANT_ID', 'rerun-tenant')
    vi.stubEnv('RERUN_TEAMS_SUBSCRIPTION_ID', 'sub-1')
    vi.stubEnv('RERUN_TEAMS_RESOURCE_GROUP', 'teams-bots')
    const calls: MicrosoftCall[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers)
        const call = { method: init?.method ?? 'GET', url: String(url), body: bodyOf(init), token: headers.get('authorization')?.replace('Bearer ', '') ?? null }
        calls.push(call)
        const said = answer(call) ?? (call.url.includes('/oauth2/v2.0/token') ? { json: { access_token: 'token', expires_in: 3600, refresh_token: 'refresh-2' } } : {})
        return Response.json(said.json ?? {}, { status: said.status ?? 200 })
    })
    return { calls, to: (part: string, method?: string) => calls.filter(call => call.url.includes(part) && (!method || call.method === method)) }
}
