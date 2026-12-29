import { visibleSpaceIds } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { requirePermission } from '@/app/api/_auth/permissions'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import { syncCoworkerBoxes } from '@/app/api/_services/coworker-box.service'
import { getWorkspaceConnection, NoEngineError } from '@/app/api/_services/workspace-engine.service'
import * as engine from '@/lib/engine/client'
import { FOREMAN_DISPLAY_NAME } from '@rerun/contracts'
import { after } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
    createBrainSkillAction,
    deleteBrainSkillAction,
    listBrainProposalsAction,
    listBrainSkillRevisionsAction,
    listBrainSkillsAction,
    loadBrainAction,
    revertBrainSkillAction,
    saveBrainPageAction,
    setBrainFilesMetaAction,
    setBrainSkillAudienceAction,
    setBrainSkillEditorsAction,
    setBrainSkillJoinLockAction,
    setCoworkerUsesBrainSkillAction,
    shareSkillToBrainAction,
    updateBrainSkillAction,
} from './brain.actions'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { listWorkspaceTablesAction } from './workspace-db.actions'
import { listWorkspaceFilesAction } from './workspace-file.actions'

vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ contextCan: () => true, requirePermission: vi.fn(), spaceIdsWhereCan: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => ({ name: 'Nordlys' }) }))
vi.mock('@/app/api/_auth/access', () => ({ actorFromContext: (ctx: unknown) => ctx, can: () => true, visibleSpaceIds: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
const chief = vi.hoisted(() => ({ available: true }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: async () => chief.available }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ syncCoworkerBoxes: vi.fn() }))
const rows = vi.hoisted(() => ({ spaces: [] as unknown[], agents: [] as unknown[] }))
const ofKind = (filter: { kind?: string | string[] }) => (row: unknown) => !filter.kind || [filter.kind].flat().includes((row as { kind?: string }).kind ?? 'coworker')
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: async (_client: unknown, table: string, _columns: unknown, filter: { kind?: string | string[] }) => ({ data: table === 'spaces' ? rows.spaces : rows.agents.filter(ofKind(filter)) }) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/app/api/_auth/workspace-target', () => ({ requireWorkspaceConnection: vi.fn() }))
vi.mock('@/app/api/_auth/brain-reader', () => ({ brainReaderOf: async () => undefined }))
vi.mock('@/app/api/_services/brain-page-access.service', () => ({ hubPagesOf: async (_id: number, pages: unknown) => pages, hubDetailOf: async (_id: number, detail: unknown) => detail, readAccessDirectory: vi.fn(), saveBrainPageAccess: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', async () => ({ ...(await import('@/app/api/_services/no-engine-error')), getWorkspaceConnection: vi.fn() }))
vi.mock('@/app/api/_services/file.service', () => ({ saveTextFile: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({
    EngineRequestError: class EngineRequestError extends Error {
        constructor(
            message: string,
            readonly status: number
        ) {
            super(message)
        }
    },
    SPACE_DATA_BASE: '/shared/db',
    SHARED_FILES_BASE: '/shared/files',
    countBrainProposals: vi.fn(),
    listBrainPages: vi.fn(),
    listBrainFileMeta: vi.fn(),
    listBrainSkills: vi.fn(async () => []),
    readBrainSkill: vi.fn(),
    createBrainSkill: vi.fn(),
    deleteBrainSkill: vi.fn(),
    setBrainSkillAudience: vi.fn(),
    setBrainSkillEditors: vi.fn(),
    shareSkillToBrain: vi.fn(),
    supportsBrainSkillAudience: vi.fn(async () => true),
    supportsBrainSkillEditors: vi.fn(async () => true),
    supportsBrainSkillHistory: vi.fn(async () => true),
    supportsBrainPageAccess: vi.fn(async () => true),
    updateBrainSkill: vi.fn(),
    listBrainSkillRevisions: vi.fn(),
    revertBrainSkill: vi.fn(),
    setBrainSkillJoinLock: vi.fn(),
    setBrainFileMeta: vi.fn(),
    writeBrainPage: vi.fn(),
    setBrainPageMeta: vi.fn(),
    listBrainProposals: vi.fn(),
    listDbTables: vi.fn(),
    listFiles: vi.fn(),
}))

const conn = { baseUrl: 'https://engine.test', apiKey: 'box-key' }

describe('a workspace without a machine yet', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(requireWorkspaceConnection).mockRejectedValue(new NoEngineError())
    })

    it('reads the Brain as not set up rather than failing', async () => {
        await expect(loadBrainAction()).resolves.toEqual({ available: false, reason: 'no_machine' })
        await expect(listBrainProposalsAction()).resolves.toEqual([])
    })

    it('lists no shared table and no shared file', async () => {
        await expect(listWorkspaceTablesAction()).resolves.toEqual({ success: true, tables: [] })
        await expect(listWorkspaceFilesAction('docs')).resolves.toEqual({ entries: [], path: 'docs' })
    })
})

describe('a workspace with a machine', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
    })

    it('reads a box that predates the Brain as outdated', async () => {
        vi.mocked(engine.listBrainPages).mockRejectedValue(new engine.EngineRequestError('failed: 404', 404))
        vi.mocked(engine.countBrainProposals).mockResolvedValue(0)
        await expect(loadBrainAction()).resolves.toEqual({ available: false, reason: 'outdated' })
    })

    it('lists the shared tables', async () => {
        vi.mocked(engine.listDbTables).mockResolvedValue([{ name: 'catalog', columns: [] }])
        await expect(listWorkspaceTablesAction()).resolves.toEqual({ success: true, tables: [{ name: 'catalog', columns: [] }] })
    })

    it('names an engine that predates the shared database rather than calling it unreachable', async () => {
        vi.mocked(engine.listDbTables).mockRejectedValue(new engine.EngineRequestError('rerun-engine GET /shared/db/tables failed: 404 Not Found', 404))
        await expect(listWorkspaceTablesAction()).resolves.toEqual({
            success: false,
            error: 'This workspace runs on a machine that needs an engine update before it can host a shared database.',
            code: 'sharedDbNeedsEngineUpdate',
        })
    })

    it('passes on why the workspace cannot be reached rather than blaming its machine', async () => {
        vi.mocked(requireWorkspaceConnection).mockRejectedValue(new Error('You are not a member of this workspace'))
        await expect(listWorkspaceTablesAction()).resolves.toEqual({ success: false, error: 'You are not a member of this workspace' })
        expect(engine.listDbTables).not.toHaveBeenCalled()
    })

    it('still fails when the machine does not answer', async () => {
        vi.mocked(engine.listBrainPages).mockRejectedValue(new Error('fetch failed'))
        vi.mocked(engine.countBrainProposals).mockResolvedValue(0)
        vi.mocked(engine.listDbTables).mockRejectedValue(new Error('fetch failed'))
        vi.mocked(engine.listFiles).mockRejectedValue(new Error('fetch failed'))
        await expect(loadBrainAction()).rejects.toThrow('fetch failed')
        await expect(listWorkspaceTablesAction()).resolves.toEqual({ success: false, error: 'Could not reach the machine of this workspace.', code: 'workspaceMachineUnreachable' })
        await expect(listWorkspaceFilesAction()).rejects.toThrow('fetch failed')
    })
})

describe('the Boxes the Brain files under', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u1', userEmail: 'theo@example.com', supabase: {} } as never)
        vi.mocked(engine.listBrainPages).mockResolvedValue([])
        vi.mocked(engine.countBrainProposals).mockResolvedValue(0)
        rows.spaces = [
            { id: 'b2', name: 'Support', sidebar_order: 2, created_at: '2026-01-02' },
            { id: 'b1', name: ' ', sidebar_order: 1, created_at: '2026-01-01' },
            { id: 'hidden', name: 'Board', sidebar_order: 0, created_at: '2026-01-01' },
        ]
        rows.agents = [
            { id: 'a1', name: 'Lead Finder', handle: 'lead-finder', space_id: 'b1', engine_agent_id: 'e1' },
            { id: 'a2', name: 'CFO', handle: 'cfo', space_id: 'hidden', engine_agent_id: 'e2' },
        ]
    })

    it('lists only the Boxes the person can open, in the sidebar order, and sends the engine the coworkers\' Boxes', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['b1', 'b2']))
        vi.mocked(engine.listBrainFileMeta).mockResolvedValue([{ path: 'deck.pdf', kind: 'file', tags: ['acme'], createdBy: 'user:theo', spaceId: 'b1', createdAt: '2026-01-01' }])
        await expect(loadBrainAction()).resolves.toEqual({
            available: true,
            pages: [],
            openProposals: 0,
            boxes: [
                { id: 'b1', name: null },
                { id: 'b2', name: 'Support' },
            ],
            coworkers: [{ id: 'a1', name: 'Lead Finder', handle: 'lead-finder', spaceId: 'b1' }],
            files: [{ path: 'deck.pdf', kind: 'file', tags: ['acme'], createdBy: 'user:theo', spaceId: 'b1', createdAt: '2026-01-01' }],
            skills: [],
            skillsAvailable: true,
            audienceAvailable: true,
            editorsAvailable: true,
            historyAvailable: true,
            pageAccessAvailable: true,
        })
        // Only once the Brain has answered: the machine takes the map of the Boxes in its own time.
        expect(syncCoworkerBoxes).not.toHaveBeenCalled()
        const [afterwards] = vi.mocked(after).mock.calls[0]
        await (afterwards as () => Promise<void>)()
        expect(syncCoworkerBoxes).toHaveBeenCalledWith(7)
    })

    it('reads the skills of an engine from before them as none, and not to be written', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue('all')
        vi.mocked(engine.listBrainSkills).mockRejectedValueOnce(new engine.EngineRequestError('rerun-engine GET /brain/skills failed: 404', 404))
        expect(await loadBrainAction()).toMatchObject({ available: true, skills: [], skillsAvailable: false })
        vi.mocked(engine.listBrainSkills).mockRejectedValueOnce(new engine.EngineRequestError('rerun-engine GET /brain/skills failed: 404', 404))
        expect(await listBrainSkillsAction()).toMatchObject({ available: false, skills: [] })
    })

    it('names the skill already in the Brain when a new one takes its name', async () => {
        vi.mocked(getWorkspaceConnection).mockResolvedValueOnce(conn)
        vi.mocked(engine.createBrainSkill).mockRejectedValue(new engine.EngineRequestError('rerun-engine POST /brain/skills failed: 409', 409))
        await expect(createBrainSkillAction({ name: 'Weekly report', description: '', body: 'Steps.' })).resolves.toMatchObject({ ok: false, code: 'brainSkillExists', params: { name: 'Weekly report' } })
        expect(engine.createBrainSkill).toHaveBeenCalledWith(conn, { name: 'Weekly report', description: '', body: 'Steps.', author: 'user:theo@example.com' })
    })

    it('signs what the team of the organization writes with its brand', async () => {
        vi.mocked(requirePermission).mockResolvedValueOnce({} as never)
        vi.mocked(requireWorkspaceContext).mockResolvedValueOnce({ userId: 'staff', userEmail: 'solveig@nordlys.test', organizationStaff: true, workspace: { id: 7 } } as never)
        vi.mocked(getWorkspaceConnection).mockResolvedValueOnce(conn)
        vi.mocked(engine.createBrainSkill).mockResolvedValue({} as never)
        await createBrainSkillAction({ name: 'Weekly report', description: '', body: 'Steps.' })
        expect(vi.mocked(engine.createBrainSkill).mock.lastCall?.[1]).toMatchObject({ author: 'user:Nordlys' })
    })

    it('reads the files of an engine from before filing as unfiled', async () => {
        vi.mocked(visibleSpaceIds).mockResolvedValue('all')
        vi.mocked(engine.listBrainFileMeta).mockRejectedValue(new engine.EngineRequestError('failed: 404', 404))
        const overview = await loadBrainAction()
        expect(overview).toMatchObject({ available: true, files: [] })
        expect(overview.available && overview.boxes.map(box => box.id)).toEqual(['hidden', 'b1', 'b2'])
    })

    it('files an import as the person who made it', async () => {
        vi.mocked(getWorkspaceConnection).mockResolvedValueOnce(conn)
        vi.mocked(engine.setBrainFileMeta).mockResolvedValue([])
        await expect(setBrainFilesMetaAction({ paths: ['brand-kit', 'brand-kit/logo.svg'], tags: ['brand'], spaceId: 'b2' })).resolves.toEqual({ ok: true, value: [] })
        expect(engine.setBrainFileMeta).toHaveBeenCalledWith(conn, { paths: ['brand-kit', 'brand-kit/logo.svg'], tags: ['brand'], spaceId: 'b2', author: 'user:theo@example.com' })
    })
})

describe('a page written from the Brain', () => {
    const input = { title: 'Launch post ideas', type: 'note' as const, content: '', sources: [], baseHash: null }
    const written = { page: { slug: 'launch-post-ideas', spaceId: null }, revisions: [] } as never
    const filed = { page: { slug: 'launch-post-ideas', spaceId: 'b2' }, revisions: [] } as never

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u1', userEmail: 'theo@example.com', supabase: {} } as never)
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(engine.writeBrainPage).mockResolvedValue(written)
        vi.mocked(engine.setBrainPageMeta).mockResolvedValue(filed)
    })

    it('is filed under the Box it was started in', async () => {
        await expect(saveBrainPageAction('launch-post-ideas', input, { spaceId: 'b2' })).resolves.toEqual({ ok: true, detail: filed })
        expect(engine.writeBrainPage).toHaveBeenCalledWith(conn, 'launch-post-ideas', { ...input, author: 'user:theo@example.com' })
        expect(engine.setBrainPageMeta).toHaveBeenCalledWith(conn, 'launch-post-ideas', { spaceId: 'b2' })
    })

    it('files nothing when it was started for everyone', async () => {
        await expect(saveBrainPageAction('launch-post-ideas', input)).resolves.toEqual({ ok: true, detail: written })
        expect(engine.setBrainPageMeta).not.toHaveBeenCalled()
    })

    it('stays written, under Everyone, when its filing fails', async () => {
        vi.mocked(engine.setBrainPageMeta).mockRejectedValue(new engine.EngineRequestError('rerun-engine PATCH failed: 500', 500))
        await expect(saveBrainPageAction('launch-post-ideas', input, { spaceId: 'b2' })).resolves.toEqual({ ok: true, detail: written })
    })
})

describe('who uses a skill of the Brain', () => {
    const skill = (audience: unknown, editors: string[] = []) => ({ slug: 'planning-qc', name: 'Planning QC', description: '', body: 'Steps.', files: [], author: null, addedAt: '2026-01-01', updatedAt: '2026-01-01', audience, editors }) as never

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u1', userEmail: 'theo@example.com', supabase: {} } as never)
        vi.mocked(visibleSpaceIds).mockResolvedValue(new Set(['b1', 'b2']))
        vi.mocked(engine.supportsBrainSkillAudience).mockResolvedValue(true)
        rows.spaces = [
            { id: 'b1', name: 'Site', sidebar_order: 1, created_at: '2026-01-01' },
            { id: 'b2', name: 'Office', sidebar_order: 2, created_at: '2026-01-01' },
            { id: 'hidden', name: 'Board', sidebar_order: 0, created_at: '2026-01-01' },
        ]
        rows.agents = [
            { id: 'a1', name: 'Beck', handle: 'beck', space_id: 'b1', engine_agent_id: 'e1' },
            { id: 'a2', name: 'CFO', handle: 'cfo', space_id: 'hidden', engine_agent_id: 'e2' },
            { id: 'a3', name: 'Assistant', handle: 'assistant', space_id: 'b2', engine_agent_id: 'e3' },
            { id: 'cos-row', kind: 'foreman', name: 'Chief of Staff', handle: null, space_id: null, engine_agent_id: 'foreman' },
        ]
        chief.available = true
    })

    it('hands the screen the audience in the hub ids', async () => {
        vi.mocked(engine.listBrainSkills).mockResolvedValueOnce([skill({ boxes: ['b1'], coworkers: ['e3', 'e-gone'] })])
        expect((await listBrainSkillsAction())?.skills[0].audience).toEqual({ boxes: ['b1'], coworkers: ['a3'] })
    })

    it('keeps the Boxes and coworkers the person cannot see when they save it', async () => {
        vi.mocked(engine.readBrainSkill).mockResolvedValue(skill({ boxes: ['hidden'], coworkers: ['e2', 'e1'] }))
        vi.mocked(engine.setBrainSkillAudience).mockImplementation(async (_conn, _slug, audience) => skill(audience))
        const result = await setBrainSkillAudienceAction('planning-qc', { boxes: ['b2'], coworkers: [] })
        expect(engine.setBrainSkillAudience).toHaveBeenCalledWith(conn, 'planning-qc', { boxes: ['b2', 'hidden'], coworkers: ['e2'] })
        expect(result).toMatchObject({ ok: true, skill: { audience: { boxes: ['b2', 'hidden'], coworkers: ['a2'] } } })
    })

    it('refuses on a machine from before the audience', async () => {
        vi.mocked(engine.supportsBrainSkillAudience).mockResolvedValue(false)
        expect(await setBrainSkillAudienceAction('planning-qc', null)).toMatchObject({ ok: false, code: 'brainSkillAudienceOutdated' })
        expect(engine.setBrainSkillAudience).not.toHaveBeenCalled()
    })

    it('adds a coworker by name from its Skills tab, and refuses to remove one its Box gives it to', async () => {
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn, engineAgentId: 'e3' } as never)
        vi.mocked(engine.listBrainSkills).mockResolvedValue([skill({ boxes: ['b1'], coworkers: [] })])
        vi.mocked(engine.readBrainSkill).mockResolvedValue(skill({ boxes: ['b1'], coworkers: [] }))
        vi.mocked(engine.setBrainSkillAudience).mockImplementation(async (_conn, _slug, audience) => skill(audience))
        expect(await setCoworkerUsesBrainSkillAction('a3', 'planning-qc', true)).toMatchObject({ ok: true, skill: { audience: { boxes: ['b1'], coworkers: ['a3'] } } })
        expect(resolveAgentTarget).toHaveBeenCalledWith('a3', 'coworkers.edit')
        expect(await setCoworkerUsesBrainSkillAction('a1', 'planning-qc', false)).toMatchObject({ ok: false, code: 'brainSkillComesWithBox' })
    })

    it('hands the screen the Chief of Staff under foreman, and drops it where the workspace has none', async () => {
        vi.mocked(engine.listBrainSkills).mockResolvedValue([skill({ boxes: [], coworkers: ['foreman', 'e1'] })])
        expect((await listBrainSkillsAction())?.skills[0].audience).toEqual({ boxes: [], coworkers: ['foreman', 'a1'] })
        chief.available = false
        expect((await listBrainSkillsAction())?.skills[0].audience).toEqual({ boxes: [], coworkers: ['a1'] })
    })

    it('keeps the Chief of Staff when the audience is saved from the Brain, and takes it out from its badge', async () => {
        vi.mocked(engine.readBrainSkill).mockResolvedValue(skill({ boxes: [], coworkers: ['foreman', 'e1'] }))
        vi.mocked(engine.setBrainSkillAudience).mockImplementation(async (_conn, _slug, audience) => skill(audience))
        await setBrainSkillAudienceAction('planning-qc', { boxes: [], coworkers: ['a1', 'a3', 'foreman'] })
        expect(engine.setBrainSkillAudience).toHaveBeenLastCalledWith(conn, 'planning-qc', { boxes: [], coworkers: ['e1', 'e3', 'foreman'] })
        await setBrainSkillAudienceAction('planning-qc', { boxes: [], coworkers: ['a1'] })
        expect(engine.setBrainSkillAudience).toHaveBeenLastCalledWith(conn, 'planning-qc', { boxes: [], coworkers: ['e1'] })
    })

    it('names the Chief of Staff beside the coworkers, so the screens read who it is', async () => {
        vi.mocked(engine.listBrainSkills).mockResolvedValue([skill({ boxes: [], coworkers: ['foreman'] })])
        expect((await listBrainSkillsAction())?.coworkers).toContainEqual({ id: 'foreman', name: 'Chief of Staff', handle: null, spaceId: '' })
        chief.available = false
        expect((await listBrainSkillsAction())?.coworkers.map(coworker => coworker.id)).not.toContain('foreman')
    })

    it('knows the Chief of Staff before its row is written, under its default name', async () => {
        rows.agents = rows.agents.filter(agent => (agent as { kind?: string }).kind !== 'foreman')
        vi.mocked(engine.listBrainSkills).mockResolvedValue([skill({ boxes: [], coworkers: ['foreman'] })])
        const view = await listBrainSkillsAction()
        expect(view?.skills[0].audience).toEqual({ boxes: [], coworkers: ['foreman'] })
        expect(view?.coworkers).toContainEqual({ id: 'foreman', name: FOREMAN_DISPLAY_NAME, handle: null, spaceId: '' })
    })

    it('adds the Chief of Staff from its Skills tab, then takes it out', async () => {
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn, engineAgentId: 'foreman' } as never)
        vi.mocked(engine.setBrainSkillAudience).mockImplementation(async (_conn, _slug, audience) => skill(audience))
        vi.mocked(engine.listBrainSkills).mockResolvedValue([skill({ boxes: [], coworkers: ['e1'] })])
        vi.mocked(engine.readBrainSkill).mockResolvedValue(skill({ boxes: [], coworkers: ['e1'] }))
        expect(await setCoworkerUsesBrainSkillAction('foreman', 'planning-qc', true)).toMatchObject({ ok: true, skill: { audience: { boxes: [], coworkers: ['a1', 'foreman'] } } })
        expect(engine.setBrainSkillAudience).toHaveBeenLastCalledWith(conn, 'planning-qc', { boxes: [], coworkers: ['e1', 'foreman'] })
        vi.mocked(engine.listBrainSkills).mockResolvedValue([skill({ boxes: [], coworkers: ['e1', 'foreman'] })])
        vi.mocked(engine.readBrainSkill).mockResolvedValue(skill({ boxes: [], coworkers: ['e1', 'foreman'] }))
        expect(await setCoworkerUsesBrainSkillAction('foreman', 'planning-qc', false)).toMatchObject({ ok: true, skill: { audience: { boxes: [], coworkers: ['a1'] } } })
        expect(engine.setBrainSkillAudience).toHaveBeenLastCalledWith(conn, 'planning-qc', { boxes: [], coworkers: ['e1'] })
    })

    it('shares a coworker skill with the audience chosen, in the engine ids', async () => {
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn, engineAgentId: 'e1' } as never)
        vi.mocked(engine.shareSkillToBrain).mockImplementation(async (_conn, _agent, _slug, _author, audience) => skill(audience))
        const result = await shareSkillToBrainAction('a1', 'planning-qc', { boxes: [], coworkers: ['a1', 'a3'] })
        expect(engine.shareSkillToBrain).toHaveBeenCalledWith(conn, 'e1', 'planning-qc', 'agent:beck', { boxes: [], coworkers: ['e1', 'e3'] })
        expect(result).toMatchObject({ ok: true, skill: { audience: { boxes: [], coworkers: ['a1', 'a3'] } } })
    })
})

describe('which coworkers can edit a skill of the Brain', () => {
    const skill = (editors: string[]) => ({ slug: 'planning-qc', name: 'Planning QC', description: '', body: 'Steps.', files: [], author: null, addedAt: '2026-01-01', updatedAt: '2026-01-01', audience: { boxes: ['b1'], coworkers: [] }, editors }) as never

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 }, userId: 'u1', role: 'admin', supabase: {} } as never)
        vi.mocked(engine.supportsBrainSkillEditors).mockResolvedValue(true)
        rows.spaces = [{ id: 'b1', name: 'Site', sidebar_order: 1, created_at: '2026-01-01' }]
        rows.agents = [
            { id: 'a1', name: 'Beck', handle: 'beck', space_id: 'b1', engine_agent_id: 'e1' },
            { id: 'a3', name: 'Assistant', handle: 'assistant', space_id: 'b1', engine_agent_id: 'e3' },
            { id: 'cos-row', kind: 'foreman', name: 'Chief of Staff', handle: null, space_id: null, engine_agent_id: 'foreman' },
        ]
    })

    it('never lets the Chief of Staff edit one: it changes a skill once the user approved', async () => {
        vi.mocked(engine.setBrainSkillEditors).mockImplementation(async (_conn, _slug, editors) => skill(editors))
        await setBrainSkillEditorsAction('planning-qc', ['a1', 'foreman'])
        expect(engine.setBrainSkillEditors).toHaveBeenCalledWith(conn, 'planning-qc', ['e1'])
    })

    it('saves them in the engine ids and hands them back in the hub ids, the audience untouched', async () => {
        vi.mocked(engine.setBrainSkillEditors).mockImplementation(async (_conn, _slug, editors) => skill([...editors, 'e-gone']))
        const result = await setBrainSkillEditorsAction('planning-qc', ['a3', 'a-unknown'])
        expect(requirePermission).toHaveBeenCalledWith('brain.approve')
        expect(engine.setBrainSkillEditors).toHaveBeenCalledWith(conn, 'planning-qc', ['e3'])
        expect(result).toMatchObject({ ok: true, skill: { editors: ['a3'], audience: { boxes: ['b1'], coworkers: [] } } })
        expect(engine.setBrainSkillAudience).not.toHaveBeenCalled()
    })

    it('refuses a role without brain.approve', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new AuthorizationError('missingPermission'))
        expect(await setBrainSkillEditorsAction('planning-qc', ['a3'])).toMatchObject({ ok: false, code: 'missingPermission' })
        expect(engine.setBrainSkillEditors).not.toHaveBeenCalled()
    })

    it('refuses on a machine from before the editors', async () => {
        vi.mocked(engine.supportsBrainSkillEditors).mockResolvedValue(false)
        expect(await setBrainSkillEditorsAction('planning-qc', ['a3'])).toMatchObject({ ok: false, code: 'brainSkillEditorsOutdated' })
        expect(engine.setBrainSkillEditors).not.toHaveBeenCalled()
    })
})

describe('the permission each part of the Brain asks', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u1', userEmail: 'theo@example.com', supabase: {} } as never)
    })

    it('deletes a skill of the Brain only with brain.approve, as the MCP server does', async () => {
        vi.mocked(requirePermission).mockImplementation(async key => {
            if (key === 'brain.approve') throw new AuthorizationError('missingPermission')
            return requireWorkspaceContext()
        })
        expect(await deleteBrainSkillAction('planning-qc')).toMatchObject({ ok: false, code: 'missingPermission' })
        expect(engine.deleteBrainSkill).not.toHaveBeenCalled()
        expect(requirePermission).toHaveBeenCalledWith('brain.approve')
    })

    it('reads the Brain with brain.read and writes a page with brain.edit', async () => {
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(engine.listBrainProposals).mockResolvedValue([])
        await listBrainProposalsAction()
        expect(requirePermission).toHaveBeenLastCalledWith('brain.read')
        vi.mocked(engine.writeBrainPage).mockResolvedValue({} as never)
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn as never)
        await saveBrainPageAction('notes', { title: 'Notes', type: 'note', content: '', sources: [], baseHash: null } as never)
        expect(requirePermission).toHaveBeenCalledWith('brain.edit')
    })
})

describe('the versions and the join lock of a skill of the Brain', () => {
    const skill = { slug: 'planning-qc', name: 'Planning QC', description: '', body: 'Steps.', files: [], author: null, addedAt: '2026-01-01', updatedAt: '2026-01-01', audience: { boxes: [], coworkers: ['e1'] }, editors: [], joinLocked: true } as never

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn as never)
        vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'u1', userEmail: 'theo@example.com', supabase: {} } as never)
        vi.mocked(requirePermission).mockImplementation(async () => requireWorkspaceContext())
        vi.mocked(engine.supportsBrainSkillHistory).mockResolvedValue(true)
        rows.spaces = []
        rows.agents = [{ id: 'a1', name: 'Beck', handle: 'beck', space_id: 'b1', engine_agent_id: 'e1' }]
    })

    it('signs a change of the content with the person, whatever the client sent', async () => {
        vi.mocked(engine.updateBrainSkill).mockResolvedValue(skill)
        await updateBrainSkillAction('planning-qc', { body: 'New steps.', author: 'agent:spoof' } as never)
        expect(engine.updateBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc', { body: 'New steps.', author: 'user:theo@example.com' })
    })

    it('lists the versions for whoever reads the Brain, and none on a machine from before them', async () => {
        vi.mocked(engine.listBrainSkillRevisions).mockResolvedValue([])
        expect(await listBrainSkillRevisionsAction('planning-qc')).toEqual([])
        expect(requirePermission).toHaveBeenCalledWith('brain.read')
        vi.mocked(engine.supportsBrainSkillHistory).mockResolvedValue(false)
        expect(await listBrainSkillRevisionsAction('planning-qc')).toBeNull()
    })

    it('restores a version as the person, only with brain.approve, and says when the skill moved since', async () => {
        vi.mocked(engine.revertBrainSkill).mockResolvedValue(skill)
        expect(await revertBrainSkillAction('planning-qc', 'r1', 'h1')).toMatchObject({ ok: true, skill: { audience: { coworkers: ['a1'] } } })
        expect(requirePermission).toHaveBeenCalledWith('brain.approve')
        expect(engine.revertBrainSkill).toHaveBeenCalledWith(conn, 'planning-qc', 'r1', 'user:theo@example.com', 'h1')
        vi.mocked(engine.revertBrainSkill).mockRejectedValue(new engine.EngineRequestError('failed: 409', 409))
        expect(await revertBrainSkillAction('planning-qc', 'r1', 'stale')).toMatchObject({ ok: false, code: 'brainSkillChangedSince' })
    })

    it('locks joining only with brain.approve, on a machine that knows the lock', async () => {
        vi.mocked(engine.setBrainSkillJoinLock).mockResolvedValue(skill)
        expect(await setBrainSkillJoinLockAction('planning-qc', true)).toMatchObject({ ok: true, skill: { joinLocked: true } })
        expect(engine.setBrainSkillJoinLock).toHaveBeenCalledWith(conn, 'planning-qc', true)
        vi.mocked(engine.supportsBrainSkillHistory).mockResolvedValue(false)
        expect(await setBrainSkillJoinLockAction('planning-qc', true)).toMatchObject({ ok: false, code: 'brainSkillHistoryOutdated' })
        vi.mocked(requirePermission).mockRejectedValue(new AuthorizationError('missingPermission'))
        expect(await setBrainSkillJoinLockAction('planning-qc', false)).toMatchObject({ ok: false, code: 'missingPermission' })
        expect(engine.setBrainSkillJoinLock).toHaveBeenCalledTimes(1)
    })
})
