import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { LINEAR_BUDGET_MS } from '@/test/time-budget'

import { NoEngineError } from './no-engine-error'

const mocks = vi.hoisted(() => ({
    resolveAgentTarget: vi.fn(),
    getWorkspaceConnection: vi.fn(),
    visibleSpaceIds: vi.fn(),
    assertSpaceAccess: vi.fn(),
    memberEmailOf: vi.fn(),
    dispatchConversationTool: vi.fn(),
    listMemories: vi.fn(),
    recallMemories: vi.fn(),
    deleteMemory: vi.fn(),
    updateMemory: vi.fn(),
    supportsMemoryUpdate: vi.fn(),
    getEngineHealth: vi.fn(),
    listFiles: vi.fn(),
    readFileText: vi.fn(),
    listBrainPages: vi.fn(),
    searchBrain: vi.fn(),
    supportsBrainSearch: vi.fn(),
    readBrainPage: vi.fn(),
    writeBrainPage: vi.fn(),
    setBrainPageMeta: vi.fn(),
    setBrainFileMeta: vi.fn(),
    deleteBrainPage: vi.fn(),
    brainReaderOf: vi.fn(),
    assertPermission: vi.fn(),
}))

class EngineRequestError extends Error {
    constructor(
        message: string,
        readonly status: number,
    ) {
        super(message)
    }
}

vi.mock('./chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget }))
vi.mock('./workspace-engine.service', async () => ({ getWorkspaceConnection: mocks.getWorkspaceConnection, ...(await import('./no-engine-error')) }))
vi.mock('./mcp-conversations.service', () => ({ dispatchConversationTool: mocks.dispatchConversationTool }))
vi.mock('@/app/api/_auth/access', () => ({ visibleSpaceIds: mocks.visibleSpaceIds, assertSpaceAccess: mocks.assertSpaceAccess }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermission: mocks.assertPermission }))
vi.mock('@/app/api/_auth/brain-reader', () => ({ brainReaderOf: mocks.brainReaderOf }))
vi.mock('@/lib/mcp/member', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/mcp/member')>()), memberEmailOf: mocks.memberEmailOf }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Nordlys' })) }))
vi.mock('@/lib/engine/client', () => ({
    EngineRequestError,
    SHARED_FILES_BASE: '/shared/files',
    agentFilesBase: (id: string) => `/agents/${id}/files`,
    listMemories: mocks.listMemories,
    recallMemories: mocks.recallMemories,
    deleteMemory: mocks.deleteMemory,
    updateMemory: mocks.updateMemory,
    supportsMemoryUpdate: mocks.supportsMemoryUpdate,
    getEngineHealth: mocks.getEngineHealth,
    listFiles: mocks.listFiles,
    readFileText: mocks.readFileText,
    listBrainPages: mocks.listBrainPages,
    searchBrain: mocks.searchBrain,
    supportsBrainSearch: mocks.supportsBrainSearch,
    readBrainPage: mocks.readBrainPage,
    writeBrainPage: mocks.writeBrainPage,
    setBrainPageMeta: mocks.setBrainPageMeta,
    setBrainFileMeta: mocks.setBrainFileMeta,
    deleteBrainPage: mocks.deleteBrainPage,
}))

const { dispatchKnowledgeTool } = await import('./mcp-knowledge.service')

const conn = { baseUrl: 'https://engine.test', apiKey: null }
const MEMBER: Actor = { kind: 'user', userId: 'u-ada', workspaceId: 7, role: 'member', boxScope: 'assigned' }
const STAFF: Actor = { kind: 'user', userId: 'u-staff', workspaceId: 7, role: 'admin', boxScope: 'all', organizationStaff: true }
const WORKSPACE: Actor = { kind: 'workspace', workspaceId: 7 }

const memory = (id: string, createdAt: string, kind = 'note', tags: string[] = []) => ({ id, kind, tags, createdAt, content: `memory ${id}`, accessCount: 3, strength: 0.4 })
const page = (slug: string, spaceId: string | null, type = 'company') => ({ slug, title: slug, type, hash: `h-${slug}`, updatedAt: '2026-11-20', updatedBy: 'user:ada', tags: [], createdBy: null, spaceId })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'engine-lea' })
    mocks.getWorkspaceConnection.mockResolvedValue(conn)
    mocks.visibleSpaceIds.mockResolvedValue(new Set(['box-sales']))
    mocks.memberEmailOf.mockResolvedValue('ada@acme.test')
})

describe('memories', () => {
    beforeEach(() => {
        mocks.listMemories.mockResolvedValue([memory('m1', '2026-11-01'), memory('m2', '2026-11-03', 'preference', ['report']), memory('m3', '2026-11-02', 'preference')])
    })

    it('lists newest first, filtered and paged on the hub, without the recall internals', async () => {
        const out = await dispatchKnowledgeTool(MEMBER, 'list_memories', { agentId: 'agent-lea', kind: 'preference', limit: 1 })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('agent-lea', 'use', MEMBER)
        expect(out).toEqual({ memories: [{ id: 'm2', kind: 'preference', tags: ['report'], content: 'memory m2', createdAt: '2026-11-03' }], total: 2, nextOffset: 1 })

        await expect(dispatchKnowledgeTool(MEMBER, 'list_memories', { agentId: 'agent-lea', tag: 'report' })).resolves.toMatchObject({ total: 1, nextOffset: null })
    })

    it('recalls by meaning, at most 20', async () => {
        mocks.recallMemories.mockResolvedValue([memory('m2', '2026-11-03')])
        await dispatchKnowledgeTool(MEMBER, 'recall_memories', { agentId: 'agent-lea', query: 'weekly report', limit: 99 })
        expect(mocks.recallMemories).toHaveBeenCalledWith(conn, 'engine-lea', { query: 'weekly report', limit: 20 })
    })

    it('deletes one memory with Can manage, and only once confirmed', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'delete_memory', { agentId: 'agent-lea', memoryId: 'm1' })).rejects.toThrow('confirm: true')
        expect(mocks.deleteMemory).not.toHaveBeenCalled()

        await expect(dispatchKnowledgeTool(MEMBER, 'delete_memory', { agentId: 'agent-lea', memoryId: 'm1', confirm: true })).resolves.toEqual({ memoryId: 'm1', deleted: true })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('agent-lea', 'coworkers.edit', MEMBER)
    })

    it('rewrites one memory in place with Can manage', async () => {
        mocks.supportsMemoryUpdate.mockResolvedValue(true)
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'm1', content: '  Reports go out on Mondays  ' })).resolves.toEqual({ memoryId: 'm1', updated: true })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith('agent-lea', 'coworkers.edit', MEMBER)
        expect(mocks.updateMemory).toHaveBeenCalledWith(conn, 'engine-lea', 'm1', 'Reports go out on Mondays')
    })

    it('refuses an empty or oversized rewrite before reaching the machine', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'm1', content: '   ' })).rejects.toThrow('content')
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'm1', content: 'x'.repeat(20_001) })).rejects.toThrow('over 20000 characters')
        expect(mocks.updateMemory).not.toHaveBeenCalled()
    })

    it('points to delete and write again on a machine that cannot edit a memory yet', async () => {
        mocks.supportsMemoryUpdate.mockResolvedValue(false)
        mocks.getEngineHealth.mockResolvedValue({ capabilities: [] })
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'm1', content: 'new' })).rejects.toThrow('must be updated')
        expect(mocks.updateMemory).not.toHaveBeenCalled()
    })

    it('asks to try again, not to delete and rewrite, while the machine does not answer', async () => {
        mocks.supportsMemoryUpdate.mockResolvedValue(false)
        mocks.getEngineHealth.mockRejectedValue(new Error('timeout'))
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'm1', content: 'new' })).rejects.toThrow('not answering right now')
        expect(mocks.updateMemory).not.toHaveBeenCalled()
    })

    it('rewrites the memory when the machine answers again with the capability', async () => {
        mocks.supportsMemoryUpdate.mockResolvedValue(false)
        mocks.getEngineHealth.mockResolvedValue({ capabilities: ['memories.update'] })
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'm1', content: 'new' })).resolves.toEqual({ memoryId: 'm1', updated: true })
    })

    it('names a memory to rewrite that the coworker does not hold', async () => {
        mocks.supportsMemoryUpdate.mockResolvedValue(true)
        mocks.updateMemory.mockRejectedValue(new EngineRequestError('memory not found', 404))
        await expect(dispatchKnowledgeTool(MEMBER, 'update_memory', { agentId: 'agent-lea', memoryId: 'nope', content: 'new' })).rejects.toThrow('No memory "nope"')
    })

    it('names a memory the coworker does not hold', async () => {
        mocks.deleteMemory.mockRejectedValue(new EngineRequestError('gone', 404))
        await expect(dispatchKnowledgeTool(MEMBER, 'delete_memory', { agentId: 'agent-lea', memoryId: 'nope', confirm: true })).rejects.toThrow('No memory "nope"')
    })
})

describe('files', () => {
    it('lists a coworker folder through its own access, and the shared folder for any member, without hidden files', async () => {
        mocks.listFiles.mockResolvedValue([
            { name: 'q1.md', type: 'file', size: 12 },
            { name: '.git', type: 'dir', size: 0 },
        ])
        await expect(dispatchKnowledgeTool(MEMBER, 'list_files', { agentId: 'agent-lea', path: '/reports/' })).resolves.toEqual({ path: 'reports', entries: [{ name: 'q1.md', path: 'reports/q1.md', type: 'file', bytes: 12 }] })
        expect(mocks.listFiles).toHaveBeenCalledWith(conn, '/agents/engine-lea/files', 'reports')

        await dispatchKnowledgeTool(MEMBER, 'list_files', { shared: true })
        expect(mocks.listFiles).toHaveBeenLastCalledWith(conn, '/shared/files', '.')
        expect(mocks.getWorkspaceConnection).toHaveBeenCalledWith(7)
    })

    it('reads a long run of slashes in a path in one pass', async () => {
        mocks.listFiles.mockResolvedValue([])
        const started = performance.now()
        await expect(dispatchKnowledgeTool(MEMBER, 'list_files', { shared: true, path: `a${'/'.repeat(100_000)}b` })).resolves.toMatchObject({ entries: [] })
        expect(performance.now() - started).toBeLessThan(LINEAR_BUDGET_MS)
        await dispatchKnowledgeTool(MEMBER, 'list_files', { shared: true, path: '//reports//' })
        expect(mocks.listFiles).toHaveBeenLastCalledWith(conn, '/shared/files', 'reports')
    })

    it('keeps the shared folder to a role that reads the Brain', async () => {
        mocks.assertPermission.mockRejectedValueOnce(new Error('missingPermission')).mockRejectedValueOnce(new Error('missingPermission'))
        await expect(dispatchKnowledgeTool(MEMBER, 'list_files', { shared: true })).rejects.toThrow('missingPermission')
        await expect(dispatchKnowledgeTool(MEMBER, 'read_file', { shared: true, path: 'notes.md' })).rejects.toThrow('missingPermission')
        expect(mocks.assertPermission).toHaveBeenCalledWith(MEMBER, 'brain.read')
        expect(mocks.listFiles).not.toHaveBeenCalled()
        expect(mocks.readFileText).not.toHaveBeenCalled()
    })

    it('asks where to read, and never both', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'list_files', {})).rejects.toThrow('shared: true')
        await expect(dispatchKnowledgeTool(MEMBER, 'list_files', { agentId: 'agent-lea', shared: true })).rejects.toThrow('not both')
    })

    it('reads a text file a page at a time, and refuses a binary one before reaching the machine', async () => {
        mocks.readFileText.mockResolvedValue({ path: 'notes.md', content: 'hello', offset: 0, nextOffset: null, totalChars: 5, truncated: false })
        await expect(dispatchKnowledgeTool(MEMBER, 'read_file', { shared: true, path: 'notes.md' })).resolves.toEqual({ path: 'notes.md', content: 'hello', offset: 0, nextOffset: null, totalChars: 5, truncated: false })

        await expect(dispatchKnowledgeTool(MEMBER, 'read_file', { shared: true, path: 'logo.png' })).rejects.toThrow('not a text file')
        expect(mocks.readFileText).toHaveBeenCalledTimes(1)
    })

    it('says so when the workspace has no machine yet', async () => {
        mocks.getWorkspaceConnection.mockRejectedValue(new NoEngineError())
        await expect(dispatchKnowledgeTool(MEMBER, 'list_files', { shared: true })).rejects.toThrow('no machine yet')
    })
})

describe('the Brain', () => {
    it('lists every page, the ones filed under a Box the caller cannot open reading as filed for everyone', async () => {
        mocks.listBrainPages.mockResolvedValue([page('pricing', 'box-sales', 'offering'), page('hiring', 'box-hr'), page('company', null)])
        const out = (await dispatchKnowledgeTool(MEMBER, 'list_brain_pages', {})) as { pages: { slug: string; spaceId: string | null }[] }
        expect(out.pages.map(({ slug, spaceId }) => ({ slug, spaceId }))).toEqual([
            { slug: 'pricing', spaceId: 'box-sales' },
            { slug: 'hiring', spaceId: null },
            { slug: 'company', spaceId: null },
        ])

        await expect(dispatchKnowledgeTool(MEMBER, 'list_brain_pages', { spaceId: 'box-hr' })).resolves.toEqual({ pages: [] })
        await expect(dispatchKnowledgeTool(MEMBER, 'list_brain_pages', { type: 'offering' })).resolves.toMatchObject({ pages: [{ slug: 'pricing' }] })
    })

    it('reads the Brain as the member behind the key, and every page for a key of the workspace', async () => {
        const reader = { id: 'u-ada', all: false, boxes: ['box-sales'] }
        mocks.brainReaderOf.mockResolvedValueOnce(reader)
        mocks.listBrainPages.mockResolvedValue([])
        await dispatchKnowledgeTool(MEMBER, 'list_brain_pages', {})
        expect(mocks.listBrainPages).toHaveBeenLastCalledWith({ ...conn, brainReader: reader })
        await dispatchKnowledgeTool(WORKSPACE, 'list_brain_pages', {})
        expect(mocks.listBrainPages).toHaveBeenLastCalledWith(conn)
        expect(mocks.brainReaderOf).toHaveBeenCalledTimes(1)
    })

    it('searches the Brain, a page filed under a Box the caller cannot open reading as filed for everyone', async () => {
        mocks.supportsBrainSearch.mockResolvedValue(true)
        const hit = (slug: string, spaceId: string | null) => ({ slug, title: slug, type: 'decision', tags: ['billing'], spaceId, score: 0.03, passages: [{ heading: 'Policy', content: `about ${slug}` }] })
        mocks.searchBrain.mockResolvedValue({ hits: [hit('refunds', 'box-sales'), hit('payroll', 'box-hr')], related: [{ slug: 'support', title: 'Support' }] })

        const out = await dispatchKnowledgeTool(MEMBER, 'search_brain', { query: '  refunds  ', limit: 50, tags: ['#Billing', ''] })
        expect(mocks.searchBrain).toHaveBeenCalledWith(conn, { query: 'refunds', limit: 10, tags: ['billing'], spaceId: undefined })
        expect(out).toEqual({
            hits: [
                { slug: 'refunds', title: 'refunds', type: 'decision', tags: ['billing'], spaceId: 'box-sales', passages: [{ heading: 'Policy', content: 'about refunds' }] },
                { slug: 'payroll', title: 'payroll', type: 'decision', tags: ['billing'], spaceId: null, passages: [{ heading: 'Policy', content: 'about payroll' }] },
            ],
            related: [{ slug: 'support', title: 'Support' }],
        })
    })

    it('finds nothing under a Box the caller cannot open, without asking the machine', async () => {
        mocks.supportsBrainSearch.mockResolvedValue(true)
        await expect(dispatchKnowledgeTool(MEMBER, 'search_brain', { query: 'payroll', spaceId: 'box-hr' })).resolves.toEqual({ hits: [], related: [] })
        expect(mocks.searchBrain).not.toHaveBeenCalled()

        mocks.searchBrain.mockResolvedValue({ hits: [], related: [] })
        await dispatchKnowledgeTool(MEMBER, 'search_brain', { query: 'deals', spaceId: 'box-sales' })
        expect(mocks.searchBrain).toHaveBeenCalledWith(conn, { query: 'deals', limit: 5, tags: [], spaceId: 'box-sales' })
    })

    it('asks for a query, and says a machine that cannot search its Brain yet must be updated', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'search_brain', { query: '  ' })).rejects.toThrow('query')
        mocks.supportsBrainSearch.mockResolvedValue(false)
        mocks.getEngineHealth.mockResolvedValue({ capabilities: [] })
        await expect(dispatchKnowledgeTool(MEMBER, 'search_brain', { query: 'refunds' })).rejects.toThrow('must be updated')
        mocks.getEngineHealth.mockRejectedValue(new Error('timeout'))
        await expect(dispatchKnowledgeTool(MEMBER, 'search_brain', { query: 'refunds' })).rejects.toThrow('not answering right now')
        expect(mocks.searchBrain).not.toHaveBeenCalled()
    })

    it('writes a page signed by the member, then files it under a Box they reach', async () => {
        mocks.writeBrainPage.mockResolvedValue({ page: { hash: 'h1', title: 'Pricing', spaceId: null }, revisions: [] })
        mocks.setBrainPageMeta.mockResolvedValue({ page: { hash: 'h1', title: 'Pricing', spaceId: 'box-sales' }, revisions: [] })

        await expect(dispatchKnowledgeTool(MEMBER, 'write_brain_page', { slug: 'pricing', title: 'Pricing', type: 'offering', content: '$29', baseHash: null, spaceId: 'box-sales' })).resolves.toEqual({ slug: 'pricing', hash: 'h1', title: 'Pricing', spaceId: 'box-sales', created: true })
        expect(mocks.assertSpaceAccess).toHaveBeenCalledWith('box-sales', 'use', MEMBER)
        expect(mocks.writeBrainPage).toHaveBeenCalledWith(conn, 'pricing', { title: 'Pricing', type: 'offering', content: '$29', sources: [], baseHash: null, author: 'user:ada@acme.test' })
        expect(mocks.setBrainPageMeta).toHaveBeenCalledWith(conn, 'pricing', { spaceId: 'box-sales' })
    })

    it('keeps a page written whose filing failed, for everyone, and says how to file it', async () => {
        mocks.writeBrainPage.mockResolvedValue({ page: { hash: 'h1', title: 'Pricing', spaceId: null }, revisions: [] })
        mocks.setBrainPageMeta.mockRejectedValue(new EngineRequestError('missing', 404))
        const out = await dispatchKnowledgeTool(MEMBER, 'write_brain_page', { slug: 'pricing', title: 'Pricing', type: 'offering', content: '$29', baseHash: null, spaceId: 'box-sales' })
        expect(out).toMatchObject({ slug: 'pricing', hash: 'h1', spaceId: null, created: true, note: expect.stringContaining('baseHash "h1"') })
    })

    it('signs with the brand for the team of the organization that runs the workspace', async () => {
        mocks.writeBrainPage.mockResolvedValue({ page: { hash: 'h1', title: 'Pricing', spaceId: null }, revisions: [] })
        await dispatchKnowledgeTool(STAFF, 'write_brain_page', { slug: 'pricing', title: 'Pricing', type: 'offering', content: '$29', baseHash: 'h0' })
        expect(mocks.writeBrainPage.mock.calls[0][2]).toMatchObject({ author: 'user:Nordlys', baseHash: 'h0' })
    })

    it('turns a stale write into a sentence that says what to do', async () => {
        mocks.writeBrainPage.mockRejectedValue(new EngineRequestError('conflict', 409))
        await expect(dispatchKnowledgeTool(MEMBER, 'write_brain_page', { slug: 'pricing', title: 'Pricing', type: 'offering', content: 'x', baseHash: 'old' })).rejects.toThrow('get_brain_page')
    })

    it('refuses what the engine would refuse, and a key with nobody behind it', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'write_brain_page', { slug: 'Pricing Page', title: 'P', type: 'offering', content: 'x', baseHash: null })).rejects.toThrow('kebab-case')
        await expect(dispatchKnowledgeTool(MEMBER, 'write_brain_page', { slug: 'pricing', title: 'P', type: 'memo', content: 'x', baseHash: null })).rejects.toThrow('Unknown page type')
        await expect(dispatchKnowledgeTool(MEMBER, 'write_brain_page', { slug: 'pricing', title: 'P', type: 'note', content: 'x'.repeat(60_001), baseHash: null })).rejects.toThrow('60000')
        await expect(dispatchKnowledgeTool(WORKSPACE, 'write_brain_page', { slug: 'pricing', title: 'P', type: 'note', content: 'x', baseHash: null })).rejects.toThrow('acts for the workspace')
        expect(mocks.writeBrainPage).not.toHaveBeenCalled()
    })

    it('names a page that does not exist', async () => {
        mocks.readBrainPage.mockRejectedValue(new EngineRequestError('missing', 404))
        await expect(dispatchKnowledgeTool(MEMBER, 'get_brain_page', { slug: 'nope' })).rejects.toThrow('No page "nope"')
    })

    it('deletes a page once confirmed', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'delete_brain_page', { slug: 'pricing' })).rejects.toThrow('confirm: true')
        await expect(dispatchKnowledgeTool(MEMBER, 'delete_brain_page', { slug: 'pricing', confirm: true })).resolves.toEqual({ slug: 'pricing', deleted: true })
    })
})

describe('file_in_box', () => {
    beforeEach(() => {
        mocks.setBrainPageMeta.mockImplementation(async (_conn, slug: string, patch: { spaceId: string | null }) => {
            if (slug === 'gone') throw new EngineRequestError('missing', 404)
            return { page: { ...page(slug, patch.spaceId), title: `Title of ${slug}` }, revisions: [] }
        })
        mocks.listFiles.mockImplementation(async (_conn, _base: string, path: string) => {
            if (path === '.') return [{ name: 'marketing', type: 'dir' }, { name: 'notes.md', type: 'file' }]
            if (path === 'marketing') return [{ name: 'creators.csv', type: 'file' }]
            if (path === 'notes.md') throw new EngineRequestError('ENOTDIR', 500)
            throw new EngineRequestError('missing', 404)
        })
    })

    it('files existing pages under a Box the member uses, without rewriting them', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing', slugs: ['zomgun-creators', 'cordonfall-creators'] })).resolves.toEqual({
            spaceId: 'box-marketing',
            pages: [
                { slug: 'zomgun-creators', title: 'Title of zomgun-creators' },
                { slug: 'cordonfall-creators', title: 'Title of cordonfall-creators' },
            ],
            files: [],
        })
        expect(mocks.assertSpaceAccess).toHaveBeenCalledWith('box-marketing', 'use', MEMBER)
        expect(mocks.setBrainPageMeta).toHaveBeenCalledWith(conn, 'zomgun-creators', { spaceId: 'box-marketing' })
        expect(mocks.writeBrainPage).not.toHaveBeenCalled()
    })

    it('gives a page back to everyone with spaceId null, with no Box to check', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: null, slugs: ['pricing'] })).resolves.toMatchObject({ spaceId: null, pages: [{ slug: 'pricing' }] })
        expect(mocks.assertSpaceAccess).not.toHaveBeenCalled()
        expect(mocks.setBrainPageMeta).toHaveBeenCalledWith(conn, 'pricing', { spaceId: null })
    })

    it('files shared files and folders that exist, signed by the member, and names the rest', async () => {
        const out = await dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing', slugs: ['gone'], paths: ['shared:marketing/creators.csv', '/marketing/', 'notes.md', 'marketing/missing.csv', 'nowhere/x.csv'] })
        expect(out).toEqual({ spaceId: 'box-marketing', pages: [], files: ['marketing/creators.csv', 'marketing', 'notes.md'], notFound: ['gone', 'shared:marketing/missing.csv', 'shared:nowhere/x.csv'] })
        expect(mocks.setBrainFileMeta).toHaveBeenCalledWith(conn, { paths: ['marketing/creators.csv', 'marketing', 'notes.md'], spaceId: 'box-marketing', author: 'user:ada@acme.test' })
    })

    it('fails when nothing it was given exists, and files nothing', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing', slugs: ['gone'], paths: ['nowhere/x.csv'] })).rejects.toThrow('relative to the shared folder')
        expect(mocks.setBrainFileMeta).not.toHaveBeenCalled()
    })

    it('reads a path under a file as not found, and still files the pages', async () => {
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing', slugs: ['pricing'], paths: ['notes.md/extract'] })).resolves.toEqual({
            spaceId: 'box-marketing',
            pages: [{ slug: 'pricing', title: 'Title of pricing' }],
            files: [],
            notFound: ['shared:notes.md/extract'],
        })
    })

    it('moves no page when the shared folder cannot be read', async () => {
        mocks.listFiles.mockRejectedValueOnce(new Error('down'))
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing', slugs: ['pricing'], paths: ['notes.md'] })).rejects.toThrow('down')
        expect(mocks.setBrainPageMeta).not.toHaveBeenCalled()
    })

    it('refuses a Box the member cannot use, a missing spaceId and an empty call', async () => {
        mocks.assertSpaceAccess.mockRejectedValueOnce(new Error('boxNotFound'))
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-hr', slugs: ['pricing'] })).rejects.toThrow('boxNotFound')
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { slugs: ['pricing'] })).rejects.toThrow('list_spaces')
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: '', slugs: ['pricing'] })).rejects.toThrow('list_spaces')
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing' })).rejects.toThrow('slugs')
        await expect(dispatchKnowledgeTool(MEMBER, 'file_in_box', { spaceId: 'box-marketing', slugs: Array.from({ length: 51 }, (_, i) => `page-${i}`) })).rejects.toThrow('50')
        expect(mocks.setBrainPageMeta).not.toHaveBeenCalled()
    })

    it('files for a turn with nobody behind it, without an author', async () => {
        await dispatchKnowledgeTool(WORKSPACE, 'file_in_box', { spaceId: 'box-marketing', paths: ['notes.md'] })
        expect(mocks.setBrainFileMeta).toHaveBeenCalledWith(conn, { paths: ['notes.md'], spaceId: 'box-marketing' })
    })
})

it('hands any other name to the conversations', async () => {
    await dispatchKnowledgeTool(MEMBER, 'list_conversations', { agentId: 'agent-lea' })
    expect(mocks.dispatchConversationTool).toHaveBeenCalledWith(MEMBER, 'list_conversations', { agentId: 'agent-lea' })
})
