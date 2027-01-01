import { isRecord } from '@rerun/contracts'

import { track } from '@/lib/analytics'

const isRefresh = (input: RequestInfo | URL) => {
    const url = typeof input === 'object' && 'url' in input ? input.url : String(input)
    return url.includes('/auth/v1/token?') && url.includes('grant_type=refresh_token')
}

// 409: two refreshes of the same session met.
const TRY_LATER = [408, 409, 429]

async function bodyOf(response: Response): Promise<Record<string, unknown>> {
    const body: unknown = await response
        .clone()
        .json()
        .catch(() => null)
    return isRecord(body) ? body : {}
}

const errorCodeOf = (body: Record<string, unknown>) => [body.error_code, body.code, body.error].find(code => typeof code === 'string') ?? null

// A phone without network asks again and again: one event per answer and per launch says it all.
const reported = new Set<string>()
function report(outcome: 'refused' | 'retried', status: number, code: string | null) {
    const key = `${status} ${code}`
    if (reported.has(key)) return
    reported.add(key)
    track('session_refresh_failed', { outcome, status, code })
}

// supabase-js signs the person out on any answer to a refresh but a session or a handful of 5xx: a 500, a
// rate limit or a firewall's page cost them their session (RER-2106). Only Supabase's own refusal does here.
// Anything else is thrown, which supabase-js takes for a network failure: it keeps the session and asks again.
export function refreshFetch(send: typeof fetch): typeof fetch {
    return async (input, init) => {
        const response = await send(input, init)
        if (!isRefresh(input)) return response

        const body = await bodyOf(response)
        if (response.ok && typeof body.access_token === 'string' && typeof body.refresh_token === 'string') return response

        const code = errorCodeOf(body)
        const refused = response.status >= 400 && response.status < 500 && !TRY_LATER.includes(response.status) && code !== null
        report(refused ? 'refused' : 'retried', response.status, code)
        if (refused) return response
        throw new Error(`The session refresh answered ${response.status}`)
    }
}
