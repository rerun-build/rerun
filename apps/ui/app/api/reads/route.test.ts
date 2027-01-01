import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ identity: vi.fn(), files: vi.fn(), rows: vi.fn(), views: vi.fn(), payments: vi.fn(), client: vi.fn() }))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: mocks.identity }))
vi.mock('@rerun/cloud/organizations.server', () => ({ readOrganizationPayments: mocks.payments, readClientSettings: mocks.client }))
vi.mock('@/app/api/_actions/file.actions', () => ({ listFilesAction: mocks.files, readFileAction: vi.fn(), readFileHeadAction: vi.fn() }))
vi.mock('@/app/api/_actions/agent.actions', () => ({ readAgentTableRowsAction: mocks.rows }))
vi.mock('@/app/api/_actions/data-views.actions', () => ({ listTableViewsAction: mocks.views, listRowFilesAction: vi.fn(), readTableGroupsAction: vi.fn(), readTableSourcesAction: vi.fn() }))
vi.mock('@/app/api/_actions/services.actions', () => ({ listCatalogServicesAction: vi.fn(), searchServicesAction: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-db.actions', () => ({ readWorkspaceTableRowsAction: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-file.actions', () => ({ listWorkspaceFilesAction: vi.fn() }))

import { AppError } from '@/lib/i18n/action-error'

import { POST } from './route'

const ask = (body: unknown) => POST(new Request('http://hub.test/api/reads', { method: 'POST', body: JSON.stringify(body) }))

describe('POST /api/reads', () => {
    beforeEach(() => {
        for (const mock of Object.values(mocks)) mock.mockReset()
        mocks.identity.mockResolvedValue({ id: 'user-1' })
    })

    it('runs the action the read stands for, never cached', async () => {
        mocks.files.mockResolvedValue({ entries: [], path: 'reports/2026' })
        const response = await ask({ name: 'agentFiles', args: ['agent-1', 'reports/2026', true] })
        expect(response.headers.get('cache-control')).toBe('private, no-store')
        expect(await response.json()).toEqual({ data: { entries: [], path: 'reports/2026' } })
        expect(mocks.files).toHaveBeenCalledWith('agent-1', 'reports/2026', true)
    })

    it('keeps the filters of a table, and null for a read with nothing to say', async () => {
        mocks.rows.mockResolvedValue(undefined)
        const params = { limit: 25, offset: 50, sort: 'name', dir: 'desc', columns: ['name', 'status'], where: [{ column: 'status', equals: 'won' }] }
        expect(await (await ask({ name: 'agentTableRows', args: ['agent-1', 'clients', params] })).json()).toEqual({ data: null })
        expect(mocks.rows).toHaveBeenCalledWith('agent-1', 'clients', params)
    })

    it('reads the payments of an organization from the start or after a line, never at an address of the caller\'s own', async () => {
        mocks.payments.mockResolvedValue({ payments: [], next: null })
        expect(await (await ask({ name: 'organizationPayments', args: [null] })).json()).toEqual({ data: { payments: [], next: null } })
        await ask({ name: 'organizationPayments', args: ['1798000000000_in_1'] })
        expect(mocks.payments.mock.calls).toEqual([[null], ['1798000000000_in_1']])
        expect((await ask({ name: 'organizationPayments', args: [{ organizationId: 'someone-else' }] })).status).toBe(400)
    })

    it('reads one part of what a client is given, for that client alone', async () => {
        mocks.client.mockResolvedValue(true)
        expect(await (await ask({ name: 'clientReplays', args: [7] })).json()).toEqual({ data: true })
        await ask({ name: 'clientAccess', args: [7] })
        expect(mocks.client.mock.calls).toEqual([['replays', 7], ['access', 7]])
        for (const args of [[], ['7'], [-1], [1.5]]) expect((await ask({ name: 'clientModels', args })).status, JSON.stringify(args)).toBe(400)
    })

    it('answers nothing without a session', async () => {
        mocks.identity.mockResolvedValue(null)
        expect((await ask({ name: 'agentFiles', args: ['agent-1', '', false] })).status).toBe(401)
        expect(mocks.files).not.toHaveBeenCalled()
    })

    it('refuses an unknown read and arguments of another shape', async () => {
        const wrong = [null, { name: 'deleteEverything', args: [] }, { name: 'constructor', args: [] }, { name: 'agentFiles', args: ['agent-1'] }, { name: 'agentFiles', args: [{}, '', false] }, { name: 'tableViews', args: [{ kind: 'other' }, 'clients'] }, { name: 'agentTableRows', args: ['agent-1', 'clients', { limit: -1, offset: 0 }] }]
        for (const body of wrong) expect((await ask(body)).status, JSON.stringify(body)).toBe(400)
    })

    it('hands back the code of a refusal, and only that it failed for anything else', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.files.mockRejectedValueOnce(new AppError('coworkerNotFound')).mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.1'))
        expect(await (await ask({ name: 'agentFiles', args: ['agent-1', '', false] })).json()).toEqual({ error: 'coworkerNotFound' })
        expect(await (await ask({ name: 'agentFiles', args: ['agent-1', '', false] })).json()).toEqual({ error: 'generic' })
        expect(logged).toHaveBeenCalledTimes(1)
        logged.mockRestore()
    })
})
