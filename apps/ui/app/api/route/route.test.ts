import { beforeEach, describe, expect, it, vi } from 'vitest'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { routeMessage } from '@/lib/ai/route'
import { aiHelperOn } from '@/lib/workspace/ai-data.server'

import { POST } from './route'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn() }))
vi.mock('@/lib/ai/route', () => ({ routeMessage: vi.fn() }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ aiHelperOn: vi.fn(async () => true) }))

const BODY = { message: 'Summarize this thread', routes: [{ name: 'Summaries', criterion: 'The first message asks to summarize a thread.' }] }

function routeRequest({ token = 'engine-key', body = BODY as unknown }: { token?: string | null; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (token !== null) headers.authorization = `Bearer ${token}`
    return new Request('https://rerun.test/api/route', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
}

describe('POST /api/route', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === 'engine-key' ? { workspaceId: 7 } : null))
    })

    it('routes nothing for a workspace that turned Smart routing off: the coworker keeps its model', async () => {
        vi.mocked(aiHelperOn).mockResolvedValueOnce(false)

        expect(await (await POST(routeRequest())).json()).toEqual({ status: 'unavailable', route: null, confidence: null })
        expect(aiHelperOn).toHaveBeenCalledWith(7, 'routing')
        expect(routeMessage).not.toHaveBeenCalled()
    })

    it('refuses a request without a valid engine key', async () => {
        expect((await POST(routeRequest({ token: null }))).status).toBe(401)
        expect((await POST(routeRequest({ token: 'nope' }))).status).toBe(401)
        expect(routeMessage).not.toHaveBeenCalled()
    })

    it('refuses a payload it does not know', async () => {
        expect((await POST(routeRequest({ body: 'not json' }))).status).toBe(400)
        expect((await POST(routeRequest({ body: { message: 'x', routes: [] } }))).status).toBe(400)
    })

    it('answers the route picked', async () => {
        vi.mocked(routeMessage).mockResolvedValue({ status: 'routed', route: 'Summaries', confidence: 0.88 })
        expect(await (await POST(routeRequest())).json()).toEqual({ status: 'routed', route: 'Summaries', confidence: 0.88 })
        expect(routeMessage).toHaveBeenCalledWith(BODY)
    })
})
