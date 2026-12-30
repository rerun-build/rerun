// The shared database, its views and the Brain seed, called with the permissions of each default role:
// reading asks for `brain.read`, changing for `brain.edit`.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, type DefaultRoleKey } from '@rerun/contracts'

const state = vi.hoisted(() => ({ perms: new Set<string>() }))
const engineMock = vi.hoisted(() => ({
    listDbTables: vi.fn(async () => [{ name: 't', rowCount: 0 }]),
    readDbTableRows: vi.fn(async () => ({ columns: [], rows: [], total: 0 })),
    deleteDbTableRows: vi.fn(async () => ({ deleted: 1 })),
    dropDbTable: vi.fn(async () => undefined),
    purgeDbTable: vi.fn(async () => ({ deleted: 2 })),
    listTableViews: vi.fn(async () => []),
    saveTableView: vi.fn(async () => ({ id: 'v', name: 'V' })),
    exportDbTable: vi.fn(async () => new Response('a,b')),
    supportsFolderZip: vi.fn(async () => true),
    fetchFolderZip: vi.fn(async () => new Response('zip')),
    supportsStreamedUploads: vi.fn(async () => true),
    uploadFileStream: vi.fn(async () => ({ path: 'q3.csv', bytes: 3 })),
    uploadFile: vi.fn(async () => undefined),
}))
const seedMock = vi.hoisted(() => ({
    requestCompanyBrainSeed: vi.fn(async () => true),
    readAnswers: vi.fn(async () => ({ company_url: '' })),
    writeAnswers: vi.fn(async () => undefined),
}))

// Only the session is stood in for: requirePermission and the permissions it reads are the real ones.
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: vi.fn(async () => ({ userId: 'u', role: 'member', permissions: state.perms, workspace: { id: 1 }, supabase: {}, userEmail: '' })),
}))
vi.mock('@/app/api/_auth/workspace-target', () => ({ requireWorkspaceConnection: vi.fn(async () => ({})) }))
vi.mock('@/app/api/_services/workspace-engine.service', async () => ({ ...(await import('@/app/api/_services/no-engine-error')) }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn(async () => ({ conn: {}, engineAgentId: 'a' })), resolveRunTarget: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ SPACE_DATA_BASE: '/shared/data', agentDataBase: (id: string) => `/agents/${id}/data`, engineRefusal: () => null, EngineUploadError: class EngineUploadError extends Error {}, ...engineMock }))
vi.mock('@/lib/brain/request-seed', () => ({ requestCompanyBrainSeed: seedMock.requestCompanyBrainSeed }))
vi.mock('@/lib/foreman/profile', () => ({ readAnswers: seedMock.readAnswers, writeAnswers: seedMock.writeAnswers }))
vi.mock('@/lib/company/firecrawl', () => ({ companySiteUrl: (input: string) => input || null }))

import { deleteWorkspaceTableRowsAction, dropWorkspaceTableAction, listWorkspaceTablesAction, purgeWorkspaceTableAction, readWorkspaceTableRowsAction } from './workspace-db.actions'
import { seedCompanyBrainAction } from './brain-seed.actions'
import { listTableViewsAction, saveTableViewAction } from './data-views.actions'
import { GET as exportTable } from '@/app/api/data/export/route'
import { POST as uploadFile } from '@/app/api/files/stream/route'
import { GET as zipFolder } from '@/app/api/files/zip/route'
import { toolFeatureNeeds, toolPermission } from '@/lib/workspace/feature-tools'

const asRole = (role: DefaultRoleKey) => {
    state.perms = new Set(DEFAULT_ROLE_PERMISSIONS[role])
}

beforeEach(() => {
    vi.clearAllMocks()
    seedMock.readAnswers.mockResolvedValue({ company_url: '' })
})

describe('shared workspace data refuses a role without the permission (RER-1988)', () => {
    it('a Viewer may read the shared database but not change or destroy it', async () => {
        asRole('viewer')
        await expect(listWorkspaceTablesAction()).resolves.toMatchObject({ success: true })
        expect(engineMock.listDbTables).toHaveBeenCalled()
        await expect(readWorkspaceTableRowsAction('t', { offset: 0, limit: 10 })).resolves.not.toBeNull()
        await expect(listTableViewsAction({ kind: 'shared' }, 't')).resolves.toMatchObject({ success: true })

        await expect(dropWorkspaceTableAction('t')).resolves.toMatchObject({ success: false })
        await expect(purgeWorkspaceTableAction('t')).resolves.toMatchObject({ success: false })
        await expect(deleteWorkspaceTableRowsAction('t', [1])).resolves.toMatchObject({ success: false })
        await expect(saveTableViewAction({ kind: 'shared' }, 't', { name: 'x' } as never)).resolves.toMatchObject({ success: false, code: 'missingPermission' })
        expect(engineMock.dropDbTable).not.toHaveBeenCalled()
        expect(engineMock.purgeDbTable).not.toHaveBeenCalled()
        expect(engineMock.deleteDbTableRows).not.toHaveBeenCalled()
        expect(engineMock.saveTableView).not.toHaveBeenCalled()
    })

    it('a Viewer may not reseed the company Brain', async () => {
        asRole('viewer')
        await expect(seedCompanyBrainAction('https://acme.example')).rejects.toThrow()
        expect(seedMock.requestCompanyBrainSeed).not.toHaveBeenCalled()
    })

    it('a Billing role may not even read the shared database', async () => {
        asRole('billing')
        await expect(listWorkspaceTablesAction()).rejects.toThrow()
        await expect(readWorkspaceTableRowsAction('t', { offset: 0, limit: 10 })).rejects.toThrow()
        await expect(listTableViewsAction({ kind: 'shared' }, 't')).resolves.toMatchObject({ success: false })
        expect(engineMock.listDbTables).not.toHaveBeenCalled()
    })

    it('a Member keeps full normal use of the shared database and the seed', async () => {
        asRole('member')
        await expect(listWorkspaceTablesAction()).resolves.toMatchObject({ success: true })
        await expect(dropWorkspaceTableAction('t')).resolves.toMatchObject({ success: true })
        await expect(saveTableViewAction({ kind: 'shared' }, 't', { name: 'x' } as never)).resolves.toMatchObject({ success: true })
        await expect(seedCompanyBrainAction('https://acme.example')).resolves.toMatchObject({ ok: true })
        expect(engineMock.dropDbTable).toHaveBeenCalled()
        expect(engineMock.saveTableView).toHaveBeenCalled()
        expect(seedMock.requestCompanyBrainSeed).toHaveBeenCalled()
    })
})

describe('the routes on the shared data refuse a role without the permission (RER-1988)', () => {
    const calls = {
        export: () => exportTable(new Request('http://hub/api/data/export?scope=shared&table=t&format=csv')),
        zip: () => zipFolder(new Request('http://hub/api/files/zip?scope=shared&path=handoff')),
        upload: () => uploadFile(new Request('http://hub/api/files/stream?scope=shared&name=q3.csv', { method: 'POST', body: 'a,b' })),
    }
    const reached = () => [engineMock.exportDbTable, engineMock.fetchFolderZip, engineMock.uploadFileStream, engineMock.uploadFile].filter(call => call.mock.calls.length > 0).length

    it.each([
        ['billing', { export: 403, zip: 403, upload: 403 }, 0],
        ['viewer', { export: 200, zip: 200, upload: 403 }, 2],
        ['member', { export: 200, zip: 200, upload: 201 }, 3],
    ] as const)('%s', async (role, statuses, engineCalls) => {
        asRole(role)
        expect({ export: (await calls.export()).status, zip: (await calls.zip()).status, upload: (await calls.upload()).status }).toEqual(statuses)
        expect(reached()).toBe(engineCalls)
    })
})

describe('the website the Brain is read from (RER-1988)', () => {
    it('is given by whoever edits the Brain, and replaced only by a role that changes the workspace', async () => {
        asRole('member')
        await expect(seedCompanyBrainAction('https://acme.example')).resolves.toMatchObject({ ok: true })
        expect(seedMock.writeAnswers).toHaveBeenCalledTimes(1)

        seedMock.readAnswers.mockResolvedValue({ company_url: 'https://acme.example' })
        await expect(seedCompanyBrainAction('https://other.example')).resolves.toMatchObject({ code: 'missingPermission' })
        expect(seedMock.writeAnswers).toHaveBeenCalledTimes(1)
        expect(seedMock.requestCompanyBrainSeed).toHaveBeenCalledTimes(1)

        await expect(seedCompanyBrainAction()).resolves.toMatchObject({ ok: true })
        state.perms = new Set(PERMISSION_KEYS)
        await expect(seedCompanyBrainAction('https://other.example')).resolves.toMatchObject({ ok: true })
        expect(seedMock.writeAnswers).toHaveBeenCalledTimes(2)
    })
})

describe('the account MCP shared-database tools carry a permission (RER-1988)', () => {
    it('requires brain.edit to run SQL and brain.read to read', () => {
        expect(toolPermission('space_db_execute')).toBe('brain.edit')
        expect(toolPermission('space_db_query')).toBe('brain.read')
        expect(toolPermission('list_space_tables')).toBe('brain.read')
        for (const tool of ['space_db_execute', 'space_db_query', 'list_space_tables']) {
            expect(toolFeatureNeeds(tool)).toContainEqual({ feature: 'brain' })
        }
    })
})
