import 'server-only'
import { matchOrganizationRoute, ORGANIZATION_API_BASE, organizationApi } from '@rerun/contracts'

import { apiFailureOf, OrganizationApiFailure } from './errors'
import { authenticateCall, runOrganizationOperation } from './dispatch'

const NO_STORE = { 'Cache-Control': 'no-store' }

function failureResponse(err: unknown, where: string, headers: HeadersInit = {}): Response {
    const { status, body } = apiFailureOf(err, where)
    return Response.json(body, { status, headers: { ...NO_STORE, ...headers } })
}

async function readJson(req: Request): Promise<unknown> {
    const text = await req.text()
    if (!text.trim()) return {}
    try {
        return JSON.parse(text)
    } catch {
        throw new OrganizationApiFailure(400, 'invalid_request', 'The body is not valid JSON.')
    }
}

// /api/organization/v1/*: the operation the path and the method name, run for the key that calls.
export async function handleOrganizationRest(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const route = url.pathname.slice(ORGANIZATION_API_BASE.length) || '/'
    const where = `${req.method} ${route}`

    const authenticated = await authenticateCall(req)
    if ('refused' in authenticated) {
        if (authenticated.refused === 'rate_limited') return failureResponse(new OrganizationApiFailure(429, 'rate_limited', 'Too many calls with this key. Wait before calling again.'), where, { 'Retry-After': String(authenticated.retryAfter) })
        return failureResponse(new OrganizationApiFailure(401, 'unauthorized', 'Missing or invalid API key. Send it as `Authorization: Bearer rko_…`.'), where, { 'WWW-Authenticate': 'Bearer' })
    }

    const match = matchOrganizationRoute(req.method, route)
    if (match.name === null) {
        if (match.allowed.length > 0) return failureResponse(new OrganizationApiFailure(405, 'method_not_allowed', `This path takes ${match.allowed.join(', ')}.`), where, { Allow: match.allowed.join(', ') })
        return failureResponse(new OrganizationApiFailure(404, 'not_found', 'There is no operation at this path.'), where)
    }

    try {
        const op = organizationApi[match.name]
        const body = 'body' in op && op.body ? await readJson(req) : undefined
        const out = await runOrganizationOperation(authenticated.call, match.name, { params: match.params, query: Object.fromEntries(url.searchParams), body })
        if (op.response === 'none') return new Response(null, { status: op.status, headers: NO_STORE })
        return Response.json(out, { status: op.status, headers: NO_STORE })
    } catch (err) {
        return failureResponse(err, where)
    }
}
