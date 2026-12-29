import { beforeEach, describe, expect, it, vi } from 'vitest'

import { apiCall, mockedHandlers, ORGANIZATION_VIEW } from '@/ee/test/organization-api-call'
import { endlessBody } from '@/test/endless-body'

const mocks = vi.hoisted(() => ({ authenticate: vi.fn() }))
vi.mock('@/ee/services/organization-api-keys.service', () => ({ authenticateOrganizationApiKey: mocks.authenticate }))
vi.mock('./handlers', async () => ({ ORGANIZATION_HANDLERS: (await import('@/ee/test/organization-api-call')).mockedHandlers() }))

const { ORGANIZATION_HANDLERS: handlers } = (await import('./handlers')) as unknown as { ORGANIZATION_HANDLERS: ReturnType<typeof mockedHandlers> }
const { handleOrganizationRest } = await import('./rest')
const { forgetRateWindows } = await import('./rate-limit')

const KEY = 'rko_test'

function call(method: string, path: string, { body, key = KEY }: { body?: string; key?: string | null } = {}) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (key) headers.authorization = `Bearer ${key}`
    return handleOrganizationRest(new Request(`https://app.test/api/organization/v1${path}`, { method, headers, body }))
}

beforeEach(() => {
    vi.clearAllMocks()
    forgetRateWindows()
    mocks.authenticate.mockResolvedValue(apiCall())
    handlers.getOrganization.mockResolvedValue(ORGANIZATION_VIEW)
    handlers.updateOrganizationBrand.mockResolvedValue(ORGANIZATION_VIEW)
})

describe('handleOrganizationRest', () => {
    it('answers 401 with how to send the key when it opens nothing', async () => {
        mocks.authenticate.mockResolvedValue(null)
        const res = await call('GET', '/organization', { key: null })
        expect(res.status).toBe(401)
        expect(res.headers.get('WWW-Authenticate')).toBe('Bearer')
        expect(await res.json()).toMatchObject({ error: { code: 'unauthorized' } })
        expect(handlers.getOrganization).not.toHaveBeenCalled()
    })

    it('answers 429 with Retry-After once the key made its calls of the minute', async () => {
        for (let index = 0; index < 120; index += 1) expect((await call('GET', '/organization')).status).toBe(200)
        const res = await call('GET', '/organization')
        expect(res.status).toBe(429)
        expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
        expect(await res.json()).toMatchObject({ error: { code: 'rate_limited' } })
    })

    it('answers 404 at a path with no operation, and 405 with Allow at one called with another method', async () => {
        const missing = await call('GET', '/nowhere')
        expect(missing.status).toBe(404)
        expect(await missing.json()).toMatchObject({ error: { code: 'not_found' } })

        const wrongMethod = await call('PUT', '/workspaces/4')
        expect(wrongMethod.status).toBe(405)
        expect(wrongMethod.headers.get('Allow')).toBe('GET, PATCH, DELETE')
    })

    it('answers what the operation returns, with the status of the registry and no cache', async () => {
        const res = await call('GET', '/organization')
        expect(res.status).toBe(200)
        expect(res.headers.get('Cache-Control')).toBe('no-store')
        expect(await res.json()).toEqual(ORGANIZATION_VIEW)

        handlers.addWorkspaceMember.mockResolvedValue({ email: 'ann@acme.test', inviteUrl: null })
        const created = await call('POST', '/workspaces/4/members', { body: JSON.stringify({ email: 'Ann@Acme.test', notify: false }) })
        expect(created.status).toBe(201)
        expect(handlers.addWorkspaceMember).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 4 }, query: {}, body: { email: 'ann@acme.test', role: 'member', boxScope: 'all', notify: false } })
    })

    it('answers 204 with no body when there is nothing to answer', async () => {
        const res = await call('DELETE', '/workspaces/4?confirm=true')
        expect(res.status).toBe(204)
        expect(await res.text()).toBe('')
        expect(handlers.deleteWorkspace).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 4 }, query: { confirm: true }, body: undefined })
    })

    it('replaces the key of an AI connection, and keeps it from an admin’s key and a read only one', async () => {
        const replace = () => call('PUT', '/workspaces/4/ai-connections/conn-1/key', { body: JSON.stringify({ apiKey: ' sk-next ' }) })
        expect((await replace()).status).toBe(204)
        expect(handlers.replaceWorkspaceAiConnectionKey).toHaveBeenCalledExactlyOnceWith(expect.anything(), { params: { workspaceId: 4, connectionId: 'conn-1' }, query: {}, body: { apiKey: 'sk-next' } })
        for (const refused of [apiCall({ role: 'admin' }), apiCall({ access: 'read' })]) {
            mocks.authenticate.mockResolvedValue(refused)
            expect((await replace()).status).toBe(403)
        }
        expect(handlers.replaceWorkspaceAiConnectionKey).toHaveBeenCalledTimes(1)
    })

    it('answers 400 to a body that is not JSON, or that does not read', async () => {
        const broken = await call('PATCH', '/organization/brand', { body: '{"name":' })
        expect(broken.status).toBe(400)
        expect(await broken.json()).toMatchObject({ error: { code: 'invalid_request', message: 'The body is not valid JSON.' } })

        const wrong = await call('PATCH', '/organization/brand', { body: JSON.stringify({ color: 'green' }) })
        expect(wrong.status).toBe(400)
        expect((await wrong.json()).error.issues).toHaveLength(1)
        expect(handlers.updateOrganizationBrand).not.toHaveBeenCalled()
    })

    it('answers 413 to a body that never ends, and stops reading it', async () => {
        const body = endlessBody(1024 * 1024)
        const request = new Request('https://app.test/api/organization/v1/organization/brand', { method: 'PATCH', body: body.stream, headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, duplex: 'half' } as RequestInit)
        const res = await handleOrganizationRest(request)
        expect(res.status).toBe(413)
        expect(await res.json()).toMatchObject({ error: { code: 'invalid_request' } })
        expect(body.pulled()).toBeLessThanOrEqual(11 * 1024 * 1024)
        expect(handlers.updateOrganizationBrand).not.toHaveBeenCalled()
    })

    it('reads an empty body as an empty object', async () => {
        const res = await call('PATCH', '/organization/brand', { body: '' })
        expect(res.status).toBe(400)
        expect(await res.json()).toMatchObject({ error: { code: 'invalid_request', issues: [expect.objectContaining({ message: 'Send at least one field' })] } })
    })

    it('answers 403 read_only_key to a read key that changes something', async () => {
        mocks.authenticate.mockResolvedValue(apiCall({ access: 'read' }))
        const res = await call('POST', '/workspaces/4/archive')
        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ error: { code: 'read_only_key' } })
    })
})
