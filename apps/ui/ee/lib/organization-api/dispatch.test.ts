import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'

import { apiCall, mockedHandlers, ORGANIZATION_VIEW } from '@/ee/test/organization-api-call'

const mocks = vi.hoisted(() => ({ authenticate: vi.fn() }))
vi.mock('@/ee/services/organization-api-keys.service', () => ({ authenticateOrganizationApiKey: mocks.authenticate }))
vi.mock('./handlers', async () => ({ ORGANIZATION_HANDLERS: (await import('@/ee/test/organization-api-call')).mockedHandlers() }))

const { ORGANIZATION_HANDLERS } = (await import('./handlers')) as unknown as { ORGANIZATION_HANDLERS: ReturnType<typeof mockedHandlers> }
const { authenticateCall, bearerOf, runOrganizationOperation } = await import('./dispatch')
const { forgetRateWindows } = await import('./rate-limit')

const handlers = ORGANIZATION_HANDLERS
const none = { params: {}, query: {}, body: undefined }

beforeEach(() => {
    vi.clearAllMocks()
    forgetRateWindows()
    handlers.getOrganization.mockResolvedValue(ORGANIZATION_VIEW)
    handlers.updateOrganizationBrand.mockResolvedValue(ORGANIZATION_VIEW)
})

describe('the rights of a key', () => {
    it('refuses a change to a read key, before the handler runs', async () => {
        await expect(runOrganizationOperation(apiCall({ access: 'read' }), 'deleteWorkspace', { params: { workspaceId: '1' }, query: { confirm: 'true' }, body: undefined })).rejects.toMatchObject({ status: 403, code: 'read_only_key' })
        expect(handlers.deleteWorkspace).not.toHaveBeenCalled()
    })

    it('lets a read key read', async () => {
        await expect(runOrganizationOperation(apiCall({ access: 'read' }), 'getOrganization', none)).resolves.toEqual(ORGANIZATION_VIEW)
    })

    it('keeps what only an owner may do from a key an admin created', async () => {
        await expect(runOrganizationOperation(apiCall({ role: 'admin' }), 'updateOrganizationBrand', { ...none, body: { name: 'North' } })).rejects.toMatchObject({ status: 403, code: 'forbidden' })
        expect(handlers.updateOrganizationBrand).not.toHaveBeenCalled()
        await expect(runOrganizationOperation(apiCall({ role: 'owner' }), 'updateOrganizationBrand', { ...none, body: { name: 'North' } })).resolves.toEqual(ORGANIZATION_VIEW)
    })

    it('lets a suspended organization read and change nothing', async () => {
        const suspended = apiCall({ status: 'suspended' })
        await expect(runOrganizationOperation(suspended, 'getOrganization', none)).resolves.toEqual(ORGANIZATION_VIEW)
        await expect(runOrganizationOperation(suspended, 'removeWorkspaceMember', { ...none, params: { workspaceId: '1', userId: '00000000-0000-4000-8000-000000000001' } })).rejects.toMatchObject({ status: 403, code: 'organization_suspended' })
        expect(handlers.removeWorkspaceMember).not.toHaveBeenCalled()
    })
})

describe('the parts of a call', () => {
    it('hands the handler each part read by its own schema', async () => {
        handlers.resendWorkspaceInvitation.mockResolvedValue({ email: 'a@b.test', inviteUrl: null })
        await runOrganizationOperation(apiCall(), 'resendWorkspaceInvitation', { params: { workspaceId: '42', invitationId: '00000000-0000-4000-8000-000000000009' }, query: { notify: 'false' }, body: undefined })
        expect(handlers.resendWorkspaceInvitation).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 42, invitationId: '00000000-0000-4000-8000-000000000009' }, query: { notify: false }, body: undefined })
    })

    it('fills the defaults of the query and of the body', async () => {
        handlers.listWorkspaces.mockResolvedValue({ data: [], nextCursor: null })
        handlers.createWorkspace.mockResolvedValue(undefined)
        await runOrganizationOperation(apiCall(), 'listWorkspaces', { params: {}, query: {}, body: undefined })
        expect(handlers.listWorkspaces.mock.calls[0][1].query).toEqual({ limit: 50 })
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        await runOrganizationOperation(apiCall(), 'createWorkspace', { params: {}, query: {}, body: { name: ' Acme ' } }).catch(() => {})
        expect(handlers.createWorkspace.mock.calls[0][1].body).toEqual({ name: 'Acme', members: [], boxes: [], coworkers: [], templates: [] })
        log.mockRestore()
    })

    it('refuses a part that does not read, before the handler runs', async () => {
        await expect(runOrganizationOperation(apiCall(), 'getWorkspace', { params: { workspaceId: 'abc' }, query: {}, body: undefined })).rejects.toBeInstanceOf(ZodError)
        await expect(runOrganizationOperation(apiCall(), 'deleteWorkspace', { params: { workspaceId: '1' }, query: {}, body: undefined })).rejects.toBeInstanceOf(ZodError)
        await expect(runOrganizationOperation(apiCall(), 'updateWorkspace', { params: { workspaceId: '1' }, query: {}, body: {} })).rejects.toBeInstanceOf(ZodError)
        await expect(runOrganizationOperation(apiCall(), 'createWorkspace', { params: {}, query: {}, body: undefined })).rejects.toBeInstanceOf(ZodError)
        expect(handlers.getWorkspace).not.toHaveBeenCalled()
        expect(handlers.deleteWorkspace).not.toHaveBeenCalled()
        expect(handlers.updateWorkspace).not.toHaveBeenCalled()
        expect(handlers.createWorkspace).not.toHaveBeenCalled()
    })

    it('fails an answer that strays from the contract of its operation', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        handlers.getOrganization.mockResolvedValue({ ...ORGANIZATION_VIEW, status: 'paused' })
        await expect(runOrganizationOperation(apiCall(), 'getOrganization', none)).rejects.toThrow('getOrganization answered outside its contract')
        log.mockRestore()
    })
})

describe('authenticateCall', () => {
    const request = (authorization?: string) => new Request('https://app.test/api/organization/v1/organization', { headers: authorization ? { authorization } : {} })

    it('reads the bearer of the request', () => {
        expect(bearerOf(request('Bearer rko_abc '))).toBe('rko_abc')
        expect(bearerOf(request('Basic abc'))).toBe('')
        expect(bearerOf(request())).toBe('')
    })

    it('refuses a key that opens nothing', async () => {
        mocks.authenticate.mockResolvedValue(null)
        await expect(authenticateCall(request('Bearer rko_nope'))).resolves.toEqual({ refused: 'unauthorized' })
        expect(mocks.authenticate).toHaveBeenCalledWith('rko_nope')
    })

    it('holds a key back once it made its calls of the minute', async () => {
        const call = apiCall()
        mocks.authenticate.mockResolvedValue(call)
        for (let index = 0; index < 120; index += 1) expect(await authenticateCall(request('Bearer rko_ok'))).toEqual({ call })
        await expect(authenticateCall(request('Bearer rko_ok'))).resolves.toMatchObject({ refused: 'rate_limited', retryAfter: expect.any(Number) })
    })
})
