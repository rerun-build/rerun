import { bestEffort, setBestEffortReporter } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const captureServerException = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@rerun/analytics/server', () => ({ captureServerException }))

import { onRequestError, register } from './instrumentation'

type RequestArgs = Parameters<typeof onRequestError>

const routeContext = { routerKind: 'App Router', routePath: '/api/agents/[id]', routeType: 'route', revalidateReason: undefined } as unknown as RequestArgs[2]

function request(path: string, headers: Record<string, string> = {}): RequestArgs[1] {
    return { path, method: 'POST', headers }
}

beforeEach(() => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs')
    captureServerException.mockClear()
})

afterEach(() => {
    setBestEffortReporter(null)
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

describe('onRequestError', () => {
    it('sends the error with the route, the method and the workspace, never the query string', async () => {
        const failure = Object.assign(new Error('agent row missing'), { digest: '4121' })

        await onRequestError(failure, request('/api/agents/a1?token=secret', { 'x-workspace-id': '42', cookie: 'sb=session' }), routeContext)

        expect(captureServerException).toHaveBeenCalledWith(failure, {
            source: 'request',
            method: 'POST',
            path: '/api/agents/a1',
            route: '/api/agents/[id]',
            route_type: 'route',
            digest: '4121',
            workspace_id: 42,
        })
    })

    it('leaves the workspace out when the request names none it can read', async () => {
        await onRequestError(new Error('boom'), request('/', { 'x-workspace-id': 'abc' }), routeContext)

        expect(captureServerException).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ workspace_id: null, digest: undefined }))
    })

    it('sends nothing from the edge runtime', async () => {
        vi.stubEnv('NEXT_RUNTIME', 'edge')

        await onRequestError(new Error('boom'), request('/'), routeContext)

        expect(captureServerException).not.toHaveBeenCalled()
    })
})

describe('register', () => {
    it('sends the failures of bestEffort to PostHog and still logs them', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        await register()
        const failure = new Error('revoke refused')

        bestEffort(Promise.reject(failure), 'slack token not revoked', { workspaceId: 3 })
        await new Promise(resolve => setImmediate(resolve))

        expect(warn).toHaveBeenCalledWith('[slack token not revoked]', { workspaceId: 3 }, failure)
        expect(captureServerException).toHaveBeenCalledWith(failure, { workspaceId: 3, source: 'slack token not revoked' })
    })
})
