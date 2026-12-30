import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import * as engine from '@/lib/engine/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { attachRowFileAction, readTableSourcesAction, requestRowFileAction, setRowFileStatusAction } from './data-views.actions'

vi.mock('@/app/api/_auth/workspace-target', () => ({ requireWorkspaceConnection: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn().mockResolvedValue({}) }))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn().mockResolvedValue({}) }))
vi.mock('@/app/api/_services/me.service', () => ({ messageAuthorOf: vi.fn().mockResolvedValue({ id: 'user-sarah', name: 'Sarah' }) }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({
    SPACE_DATA_BASE: '/shared/data',
    agentDataBase: (id: string) => `/agents/${id}/data`,
    readTableSources: vi.fn(),
    createRowFile: vi.fn(),
    updateRowFile: vi.fn(),
    engineRefusal: (err: unknown) => (err instanceof Error && err.message.includes('{"error"') ? JSON.parse(err.message.slice(err.message.indexOf('{'))).error : null),
}))

const conn = { baseUrl: 'https://engine.test', apiKey: 'box-key' }
const rows = [{ email: 'paul@chezpaul.fr' }]

describe('readTableSourcesAction', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn as never)
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn, engineAgentId: 'engine-agent' } as never)
    })

    it('asks the database of the scope', async () => {
        const result = { calls: {}, rows: [{ sources: [], cells: {} }] }
        vi.mocked(engine.readTableSources).mockResolvedValue(result)
        await expect(readTableSourcesAction({ kind: 'agent', agentId: 'a1' }, rows)).resolves.toEqual(result)
        expect(engine.readTableSources).toHaveBeenCalledWith(conn, '/agents/engine-agent/data', rows)
        await readTableSourcesAction({ kind: 'shared' }, rows)
        expect(engine.readTableSources).toHaveBeenLastCalledWith(conn, '/shared/data', rows)
    })

    it('answers null for an engine that predates the route', async () => {
        vi.mocked(engine.readTableSources).mockRejectedValue(new Error('rerun-engine POST /shared/data/sources failed: 404 Not Found'))
        await expect(readTableSourcesAction({ kind: 'shared' }, rows)).resolves.toBeNull()
    })

    it('answers null when the scope cannot be reached', async () => {
        vi.mocked(resolveAgentTarget).mockRejectedValue(new Error('No agent'))
        await expect(readTableSourcesAction({ kind: 'agent', agentId: 'gone' }, rows)).resolves.toBeNull()
        expect(engine.readTableSources).not.toHaveBeenCalled()
    })
})

describe('the files of a row', () => {
    const sarah = { id: 'user-sarah', name: 'Sarah' }
    const upload = { path: 'row-files/reels/1/cover.png', name: 'cover.png', size: 42, mime: 'image/png' }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn as never)
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn, engineAgentId: 'engine-agent' } as never)
    })

    it('signs a request with the member of the session', async () => {
        vi.mocked(engine.createRowFile).mockResolvedValue({ id: 'f1' } as never)
        await requestRowFileAction({ kind: 'agent', agentId: 'a1' }, 'reels', 1, 'Cover photo')
        expect(engine.createRowFile).toHaveBeenCalledWith(conn, '/agents/engine-agent/data', 'reels', 1, { label: 'Cover photo', by: sarah })
    })

    it('fills the piece asked for, or adds a new one', async () => {
        vi.mocked(engine.updateRowFile).mockResolvedValue({ id: 'f1' } as never)
        vi.mocked(engine.createRowFile).mockResolvedValue({ id: 'f2' } as never)
        await attachRowFileAction({ kind: 'shared' }, 'reels', 1, upload, 'f1')
        expect(engine.updateRowFile).toHaveBeenCalledWith(conn, '/shared/data', 'reels', 'f1', { file: upload, by: sarah })
        await attachRowFileAction({ kind: 'shared' }, 'reels', 1, upload)
        expect(engine.createRowFile).toHaveBeenCalledWith(conn, '/shared/data', 'reels', 1, { file: upload, by: sarah })
    })

    it("passes on the engine's reason for a refusal", async () => {
        vi.mocked(engine.updateRowFile).mockRejectedValue(new Error('rerun-engine PATCH /shared/data/tables/reels/files/f1 failed: 400 {"error":"A piece needs its file before it is received or verified."}'))
        await expect(setRowFileStatusAction({ kind: 'shared' }, 'reels', 'f1', 'verified')).resolves.toEqual({ success: false, error: 'A piece needs its file before it is received or verified.' })
    })
})
