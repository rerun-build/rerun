import { NextResponse } from 'next/server'
import { requestHost } from '@/lib/request-host'

export const SUPABASE_SESSION_COOKIE = /^sb-.+-auth-token/

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const OWN_FETCH_SITES = new Set(['same-origin', 'none'])
const BEARER_PREFIX = 'Bearer '

type IncomingRequest = { method: string; headers: Headers; url: string }

function carriesBrowserSession(headers: Headers): boolean {
    const cookie = headers.get('cookie')
    if (!cookie) return false
    return cookie.split(';').some(pair => SUPABASE_SESSION_COOKIE.test(pair.trim().split('=')[0]))
}

function carriesBearer(headers: Headers): boolean {
    const authorization = headers.get('authorization') ?? ''
    return authorization.startsWith(BEARER_PREFIX) && authorization.slice(BEARER_PREFIX.length).trim() !== ''
}

function originHost(origin: string): string | null {
    try {
        return new URL(origin).host
    } catch {
        return null
    }
}

type Provenance = { fetchSite: string | null; origin: string | null; servedHost: string }

function provenanceOf(request: IncomingRequest): Provenance {
    return {
        fetchSite: request.headers.get('sec-fetch-site'),
        origin: request.headers.get('origin'),
        servedHost: requestHost(request.headers) ?? new URL(request.url).host,
    }
}

function sentByOwnApp({ fetchSite, origin, servedHost }: Provenance): boolean {
    if (fetchSite) return OWN_FETCH_SITES.has(fetchSite)
    if (origin === null) return true
    return originHost(origin) === servedHost
}

// A browser session only writes through what its own app sends: a write that carries the session
// cookie and says it comes from another origin is refused before anything reads the session. Calls
// signed with a bearer token, and requests without a session, are not concerned.
export function sessionOriginRefusal(request: IncomingRequest): NextResponse | null {
    if (SAFE_METHODS.has(request.method.toUpperCase())) return null
    if (carriesBearer(request.headers) || !carriesBrowserSession(request.headers)) return null
    const provenance = provenanceOf(request)
    if (sentByOwnApp(provenance)) return null
    console.warn('[session-origin] write refused', {
        method: request.method.toUpperCase(),
        path: new URL(request.url).pathname,
        fetchSite: provenance.fetchSite,
        origin: provenance.origin === null ? null : (originHost(provenance.origin) ?? 'null'),
        host: provenance.servedHost,
    })
    return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
}
