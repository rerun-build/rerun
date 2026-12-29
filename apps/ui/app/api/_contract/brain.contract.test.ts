import { mobileApi, type BrainPage, type BrainPageSummary, type BrainProposal, type BrainRevision, type BrainSkill, type BrainSkillRevision } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { EngineRequestError } from '@/lib/engine/client'
import { forgetMachine } from '@/lib/engine/engine-memory'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

type Tables = Database['public']['Tables']
type Row<T extends keyof Tables> = Partial<Tables[T]['Row']>

// The Brain screen of the app: the web's Brain actions run for real on a fake database, the engine
// behind them is what is replaced.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

const engine = vi.hoisted(() => ({
    listBrainPages: vi.fn<typeof import('@/lib/engine/client').listBrainPages>(),
    countBrainProposals: vi.fn<typeof import('@/lib/engine/client').countBrainProposals>(),
    listBrainFileMeta: vi.fn<typeof import('@/lib/engine/client').listBrainFileMeta>(),
    listBrainSkills: vi.fn<typeof import('@/lib/engine/client').listBrainSkills>(),
    supportsBrainSkillAudience: vi.fn<typeof import('@/lib/engine/client').supportsBrainSkillAudience>(),
    supportsBrainSkillEditors: vi.fn<typeof import('@/lib/engine/client').supportsBrainSkillEditors>(),
    supportsBrainSkillHistory: vi.fn<typeof import('@/lib/engine/client').supportsBrainSkillHistory>(),
    listBrainSkillRevisions: vi.fn<typeof import('@/lib/engine/client').listBrainSkillRevisions>(),
    readBrainSkillRevision: vi.fn<typeof import('@/lib/engine/client').readBrainSkillRevision>(),
    revertBrainSkill: vi.fn<typeof import('@/lib/engine/client').revertBrainSkill>(),
    setBrainSkillJoinLock: vi.fn<typeof import('@/lib/engine/client').setBrainSkillJoinLock>(),
    setBrainAgentBoxes: vi.fn<typeof import('@/lib/engine/client').setBrainAgentBoxes>(),
    readBrainPage: vi.fn<typeof import('@/lib/engine/client').readBrainPage>(),
    writeBrainPage: vi.fn<typeof import('@/lib/engine/client').writeBrainPage>(),
    setBrainPageMeta: vi.fn<typeof import('@/lib/engine/client').setBrainPageMeta>(),
    setBrainPageAccess: vi.fn<typeof import('@/lib/engine/client').setBrainPageAccess>(),
    supportsBrainPageAccess: vi.fn<typeof import('@/lib/engine/client').supportsBrainPageAccess>(),
    supportsBrainExport: vi.fn<typeof import('@/lib/engine/client').supportsBrainExport>(),
    fetchBrainExport: vi.fn<typeof import('@/lib/engine/client').fetchBrainExport>(),
    deleteBrainPage: vi.fn<typeof import('@/lib/engine/client').deleteBrainPage>(),
    confirmBrainSections: vi.fn<typeof import('@/lib/engine/client').confirmBrainSections>(),
    readBrainRevision: vi.fn<typeof import('@/lib/engine/client').readBrainRevision>(),
    listBrainProposals: vi.fn<typeof import('@/lib/engine/client').listBrainProposals>(),
    decideBrainProposal: vi.fn<typeof import('@/lib/engine/client').decideBrainProposal>(),
    createBrainSkill: vi.fn<typeof import('@/lib/engine/client').createBrainSkill>(),
    updateBrainSkill: vi.fn<typeof import('@/lib/engine/client').updateBrainSkill>(),
    deleteBrainSkill: vi.fn<typeof import('@/lib/engine/client').deleteBrainSkill>(),
    readBrainSkill: vi.fn<typeof import('@/lib/engine/client').readBrainSkill>(),
    setBrainSkillAudience: vi.fn<typeof import('@/lib/engine/client').setBrainSkillAudience>(),
    shareSkillToBrain: vi.fn<typeof import('@/lib/engine/client').shareSkillToBrain>(),
    listSkills: vi.fn<typeof import('@/lib/engine/client').listSkills>(),
    listFiles: vi.fn<typeof import('@/lib/engine/client').listFiles>(),
    listDbTables: vi.fn<typeof import('@/lib/engine/client').listDbTables>(),
    readDbTableRows: vi.fn<typeof import('@/lib/engine/client').readDbTableRows>(),
}))
const seed = vi.hoisted(() => ({ requestCompanyBrainSeed: vi.fn(async () => true) }))

vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: () => undefined }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
vi.mock('@/supabase/session/getServerSession', async importOriginal => (await import('@/test/mobile-contract')).workspaceSessionMock(state, importOriginal))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
vi.mock('@/lib/brain/request-seed', () => seed)
vi.mock('@/lib/foreman/profile', () => ({ readAnswers: async () => ({ company_url: 'https://atelier-nord.fr' }), writeAnswers: async () => {} }))

const agents: Row<'agents'>[] = [{ id: 'agent-scout', name: 'Scout', handle: 'scout', kind: 'coworker', workspace_id: 7, space_id: 'space-sales', engine_agent_id: 'eng-scout', disabled_at: null, disabled_reason: null }]
const spaces: Row<'spaces'>[] = [{ id: 'space-sales', workspace_id: 7, name: 'Sales', visibility: 'workspace', sidebar_order: 0, created_at: '2026-11-02T09:00:00.000Z' }]
const engine_pool: Row<'engine_pool'>[] = [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }]

const zip = new Uint8Array([0x50, 0x4b, 0x05, 0x06])
const summary: BrainPageSummary = { slug: 'voice', title: 'Voice', type: 'voice', hash: 'h-1', updatedAt: '2026-12-10T09:00:00.000Z', updatedBy: 'agent:scout', tags: [], createdBy: 'seed', spaceId: null, access: null }
const page: BrainPage = { ...summary, tags: [], content: '## Tone\nWarm and plain.', sources: [], unconfirmed: ['Tone'], links: [], backlinks: [{ slug: 'offering', title: 'Offering' }] }
const revision: BrainRevision = { id: 'rev-1', slug: 'voice', title: 'Voice', hash: 'h-0', author: 'seed', proposalId: null, createdAt: '2026-12-01T09:00:00.000Z' }
const proposal: BrainProposal = {
    id: 'prop-1',
    agentId: 'eng-scout',
    agentName: 'Scout',
    sessionId: 'session-1',
    slug: 'voice',
    mode: 'edit',
    title: 'Voice',
    headline: 'Shorter sentences',
    highlights: [{ label: 'Length', before: 'Long', after: 'Short' }],
    type: 'voice',
    content: '## Tone\nWarm, plain and short.',
    reason: 'Customers asked for shorter emails.',
    sources: [],
    baseHash: 'h-1',
    tags: [],
    status: 'proposed',
    outdated: false,
    currentContent: page.content,
    createdAt: '2026-12-11T09:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
}
const skill: BrainSkill = { slug: 'weekly-report', name: 'Weekly report', description: 'The Monday report', body: 'Write it.', files: [], author: 'user:ada@atelier-nord.fr', addedAt: '2026-12-01T09:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z', audience: null, editors: [] } as unknown as BrainSkill
const skillRevision: BrainSkillRevision = { id: 'sr-1', slug: 'weekly-report', hash: 'sh-1', author: 'user:ada@atelier-nord.fr', kind: 'write', createdAt: '2026-12-01T09:00:00.000Z' }
const outsideRevision: BrainSkillRevision = { id: 'sr-2', slug: 'weekly-report', hash: 'sh-2', author: null, kind: 'outside', createdAt: '2026-12-02T09:00:00.000Z' }

beforeEach(() => {
    forgetMachine(7)
    state.db = fakeSupabase(tableResolver({ agents, spaces, engine_pool, space_members: [], workspace_members: [] }))
    state.ctx = contractContext(state.db)
    for (const mock of Object.values(engine)) mock.mockReset()
    engine.listBrainPages.mockResolvedValue([summary])
    engine.countBrainProposals.mockResolvedValue(1)
    engine.listBrainFileMeta.mockResolvedValue([])
    engine.listBrainSkills.mockResolvedValue([skill])
    engine.supportsBrainSkillAudience.mockResolvedValue(true)
    engine.supportsBrainSkillEditors.mockResolvedValue(true)
    engine.supportsBrainSkillHistory.mockResolvedValue(true)
    engine.listBrainSkillRevisions.mockResolvedValue([outsideRevision, skillRevision])
    engine.readBrainSkillRevision.mockResolvedValue({ revision: skillRevision, description: 'The Monday report', body: 'Write it.', files: ['references/template.md'], restorable: true })
    engine.revertBrainSkill.mockResolvedValue(skill)
    engine.setBrainSkillJoinLock.mockResolvedValue({ ...skill, joinLocked: true })
    engine.setBrainAgentBoxes.mockResolvedValue()
    engine.readBrainPage.mockResolvedValue({ page, revisions: [revision] })
    engine.writeBrainPage.mockResolvedValue({ page, revisions: [revision] })
    engine.setBrainPageMeta.mockResolvedValue({ page, revisions: [revision] })
    engine.supportsBrainPageAccess.mockResolvedValue(true)
    engine.supportsBrainExport.mockResolvedValue(true)
    engine.fetchBrainExport.mockImplementation(async () => new Response(zip, { headers: { 'Content-Type': 'application/zip' } }))
    engine.setBrainPageAccess.mockImplementation(async (_conn, _slug, access) => ({ page: { ...page, access }, revisions: [revision] }))
    engine.deleteBrainPage.mockResolvedValue()
    engine.confirmBrainSections.mockResolvedValue({ page: { ...page, unconfirmed: [] }, revisions: [revision] })
    engine.readBrainRevision.mockResolvedValue({ revision, content: '## Tone\nWarm.' })
    engine.listBrainProposals.mockResolvedValue([proposal])
    engine.decideBrainProposal.mockResolvedValue({ ...proposal, status: 'accepted' })
    engine.createBrainSkill.mockResolvedValue(skill)
    engine.updateBrainSkill.mockResolvedValue(skill)
    engine.deleteBrainSkill.mockResolvedValue()
    engine.readBrainSkill.mockResolvedValue(skill)
    engine.setBrainSkillAudience.mockResolvedValue(skill)
    engine.shareSkillToBrain.mockResolvedValue(skill)
    engine.listSkills.mockResolvedValue([])
    engine.listFiles.mockResolvedValue([{ name: 'Clients', type: 'dir', size: 0 }, { name: 'charte.pdf', type: 'file', size: 2048 }] as never)
    engine.listDbTables.mockResolvedValue([{ name: 'clients', columns: [{ name: 'id', type: 'INTEGER', pk: true, notnull: true }], rows: 1 }])
    engine.readDbTableRows.mockResolvedValue({ columns: ['id'], rows: [{ id: 1 }], total: 1 })
})

describe('the Brain of the app', { timeout: 30_000 }, () => {
    it('opens on the pages, the Boxes and what waits for review', async () => {
        const { GET } = await import('@/app/api/v1/brain/route')
        const overview = (await expectContract(mobileApi.getBrain, await callRoute(GET, mobileApi.getBrain))) as { available: boolean; openProposals: number; boxes: unknown[] }
        expect(overview).toMatchObject({ available: true, openProposals: 1, boxes: [{ id: 'space-sales', name: 'Sales' }] })
    })

    it('says when the workspace has no machine yet', async () => {
        state.db = fakeSupabase(tableResolver({ agents, spaces, engine_pool: [], space_members: [], workspace_members: [] }))
        state.ctx = contractContext(state.db)
        forgetMachine(7)
        const { GET } = await import('@/app/api/v1/brain/route')
        expect(await expectContract(mobileApi.getBrain, await callRoute(GET, mobileApi.getBrain))).toEqual({ available: false, reason: 'no_machine' })
    })

    it('fills an empty Brain from the website', async () => {
        const { POST } = await import('@/app/api/v1/brain/seed/route')
        await expectContract(mobileApi.seedBrain, await callRoute(POST, mobileApi.seedBrain, { body: {} }))
        expect(seed.requestCompanyBrainSeed).toHaveBeenCalled()
    })

    it('reads, writes, files and deletes a page', async () => {
        const route = await import('@/app/api/v1/brain/pages/[slug]/route')
        expect(await expectContract(mobileApi.getBrainPage, await callRoute(route.GET, mobileApi.getBrainPage, { params: { slug: 'voice' } }))).toMatchObject({ page: { slug: 'voice' } })
        await expectContract(mobileApi.saveBrainPage, await callRoute(route.PUT, mobileApi.saveBrainPage, { params: { slug: 'voice' }, body: { title: 'Voice', type: 'voice', content: '## Tone\nWarm.', sources: [], baseHash: 'h-1' } }))
        await expectContract(mobileApi.deleteBrainPage, await callRoute(route.DELETE, mobileApi.deleteBrainPage, { params: { slug: 'voice' } }))
        const meta = await import('@/app/api/v1/brain/pages/[slug]/meta/route')
        await expectContract(mobileApi.setBrainPageMeta, await callRoute(meta.PATCH, mobileApi.setBrainPageMeta, { params: { slug: 'voice' }, body: { tags: ['tone'] } }))
    })

    it('chooses who reads a page, from the members the workspace has', async () => {
        const directory = await import('@/app/api/v1/brain/access-directory/route')
        await expectContract(mobileApi.getBrainAccessDirectory, await callRoute(directory.GET, mobileApi.getBrainAccessDirectory))
        const { PUT } = await import('@/app/api/v1/brain/pages/[slug]/access/route')
        const saved = await expectContract(mobileApi.setBrainPageAccess, await callRoute(PUT, mobileApi.setBrainPageAccess, { params: { slug: 'voice' }, body: { access: { members: [], boxes: ['space-sales'], coworkers: ['agent-scout'] } } }))
        expect(saved).toMatchObject({ page: { access: { boxes: ['space-sales'], coworkers: ['agent-scout'] } } })
        expect(engine.setBrainPageAccess).toHaveBeenCalledWith(expect.anything(), 'voice', expect.objectContaining({ boxes: ['space-sales'], coworkers: ['eng-scout'] }))
    })

    it('says the machine must be updated before it keeps who reads a page', async () => {
        engine.supportsBrainPageAccess.mockResolvedValue(false)
        const { PUT } = await import('@/app/api/v1/brain/pages/[slug]/access/route')
        await expectContract(mobileApi.setBrainPageAccess, await callRoute(PUT, mobileApi.setBrainPageAccess, { params: { slug: 'voice' }, body: { access: null } }), 400)
    })

    it('downloads the pages as a ZIP built for the person as its reader', async () => {
        const { GET } = await import('@/app/api/v1/brain/export/route')
        expect(await expectContract(mobileApi.exportBrainPages, await callRoute(GET, mobileApi.exportBrainPages))).toEqual(zip)
        expect(engine.fetchBrainExport).toHaveBeenCalledWith(expect.objectContaining({ brainReader: expect.objectContaining({ id: expect.any(String) }) }), expect.anything())
    })

    it('says the machine must be updated before it downloads the pages', async () => {
        engine.supportsBrainExport.mockResolvedValue(false)
        const { GET } = await import('@/app/api/v1/brain/export/route')
        expect(await expectContract(mobileApi.exportBrainPages, await callRoute(GET, mobileApi.exportBrainPages), 409)).toMatchObject({ code: 'brainExportEngineOutdated' })
    })

    it('answers 409 when the page moved since it was read', async () => {
        engine.writeBrainPage.mockRejectedValue(new EngineRequestError('conflict', 409))
        const { PUT } = await import('@/app/api/v1/brain/pages/[slug]/route')
        await expectContract(mobileApi.saveBrainPage, await callRoute(PUT, mobileApi.saveBrainPage, { params: { slug: 'voice' }, body: { title: 'Voice', type: 'voice', content: 'x', sources: [], baseHash: 'h-0' } }), 409)
    })

    it('confirms the sections read from the web, and reads an older version', async () => {
        const confirm = await import('@/app/api/v1/brain/pages/[slug]/confirm/route')
        expect(await expectContract(mobileApi.confirmBrainSections, await callRoute(confirm.POST, mobileApi.confirmBrainSections, { params: { slug: 'voice' }, body: { headings: null } }))).toMatchObject({ page: { unconfirmed: [] } })
        const version = await import('@/app/api/v1/brain/pages/[slug]/revisions/[revisionId]/route')
        expect(await expectContract(mobileApi.getBrainRevision, await callRoute(version.GET, mobileApi.getBrainRevision, { params: { slug: 'voice', revisionId: 'rev-1' } }))).toMatchObject({ revision: { id: 'rev-1' } })
    })

    it('lists the proposals and accepts one', async () => {
        const list = await import('@/app/api/v1/brain/proposals/route')
        expect(await expectContract(mobileApi.listBrainProposals, await callRoute(list.GET, mobileApi.listBrainProposals))).toMatchObject({ proposals: [{ id: 'prop-1' }] })
        const decide = await import('@/app/api/v1/brain/proposals/[id]/route')
        expect(await expectContract(mobileApi.decideBrainProposal, await callRoute(decide.POST, mobileApi.decideBrainProposal, { params: { id: 'prop-1' }, body: { decision: 'accept' } }))).toMatchObject({ proposal: { status: 'accepted' } })
    })

    it('lists what the workspace published', async () => {
        const { GET } = await import('@/app/api/v1/brain/published/route')
        await expectContract(mobileApi.listBrainPublished, await callRoute(GET, mobileApi.listBrainPublished))
    })

    it('lists, writes, shares and deletes the skills', async () => {
        const skills = await import('@/app/api/v1/brain/skills/route')
        expect(await expectContract(mobileApi.listBrainSkills, await callRoute(skills.GET, mobileApi.listBrainSkills))).toMatchObject({ available: true, skills: [{ slug: 'weekly-report' }] })
        await expectContract(mobileApi.createBrainSkill, await callRoute(skills.POST, mobileApi.createBrainSkill, { body: { name: 'Weekly report', description: '', body: 'Write it.' } }))
        const one = await import('@/app/api/v1/brain/skills/[slug]/route')
        await expectContract(mobileApi.updateBrainSkill, await callRoute(one.PATCH, mobileApi.updateBrainSkill, { params: { slug: 'weekly-report' }, body: { description: 'Monday' } }))
        await expectContract(mobileApi.deleteBrainSkill, await callRoute(one.DELETE, mobileApi.deleteBrainSkill, { params: { slug: 'weekly-report' } }))
        const audience = await import('@/app/api/v1/brain/skills/[slug]/audience/route')
        await expectContract(mobileApi.setBrainSkillAudience, await callRoute(audience.PUT, mobileApi.setBrainSkillAudience, { params: { slug: 'weekly-report' }, body: { audience: null } }))
        const shareable = await import('@/app/api/v1/brain/shareable-skills/route')
        await expectContract(mobileApi.listShareableSkills, await callRoute(shareable.GET, mobileApi.listShareableSkills))
        const share = await import('@/app/api/v1/brain/skill-shares/route')
        await expectContract(mobileApi.shareSkillToBrain, await callRoute(share.POST, mobileApi.shareSkillToBrain, { body: { agentId: 'agent-scout', slug: 'weekly-report' } }))
    })

    it('lists the versions of a skill, reads one, restores it and locks joining it', async () => {
        const versions = await import('@/app/api/v1/brain/skills/[slug]/revisions/route')
        expect(await expectContract(mobileApi.listBrainSkillRevisions, await callRoute(versions.GET, mobileApi.listBrainSkillRevisions, { params: { slug: 'weekly-report' } }))).toMatchObject({
            revisions: [{ kind: 'outside', author: null }, { kind: 'write' }],
        })
        const one = await import('@/app/api/v1/brain/skills/[slug]/revisions/[revisionId]/route')
        await expectContract(mobileApi.getBrainSkillRevision, await callRoute(one.GET, mobileApi.getBrainSkillRevision, { params: { slug: 'weekly-report', revisionId: 'sr-1' } }))
        const revert = await import('@/app/api/v1/brain/skills/[slug]/revert/route')
        await expectContract(mobileApi.revertBrainSkill, await callRoute(revert.POST, mobileApi.revertBrainSkill, { params: { slug: 'weekly-report' }, body: { revisionId: 'sr-1', expectedHash: 'sh-1' } }))
        const lock = await import('@/app/api/v1/brain/skills/[slug]/join-lock/route')
        expect(await expectContract(mobileApi.setBrainSkillJoinLock, await callRoute(lock.PUT, mobileApi.setBrainSkillJoinLock, { params: { slug: 'weekly-report' }, body: { locked: true } }))).toMatchObject({ skill: { joinLocked: true } })
    })

    it('answers 409 when the skill moved since the version was read', async () => {
        engine.revertBrainSkill.mockRejectedValue(new EngineRequestError('rerun-engine POST /brain/skills/weekly-report/revert/sr-1 failed: 409', 409))
        const revert = await import('@/app/api/v1/brain/skills/[slug]/revert/route')
        await expectContract(mobileApi.revertBrainSkill, await callRoute(revert.POST, mobileApi.revertBrainSkill, { params: { slug: 'weekly-report' }, body: { revisionId: 'sr-1', expectedHash: 'stale' } }), 409)
    })

    it('lists a folder of the shared folder, the shared tables and their rows', async () => {
        const files = await import('@/app/api/v1/brain/files/route')
        expect(await expectContract(mobileApi.listSharedFiles, await callRoute(files.GET, mobileApi.listSharedFiles, { query: { path: '' } }))).toEqual({ path: '', entries: [{ name: 'Clients', type: 'dir', size: 0 }, { name: 'charte.pdf', type: 'file', size: 2048 }] })
        const tables = await import('@/app/api/v1/brain/tables/route')
        await expectContract(mobileApi.listSharedTables, await callRoute(tables.GET, mobileApi.listSharedTables))
        const rows = await import('@/app/api/v1/brain/tables/[table]/route')
        expect(await expectContract(mobileApi.readSharedTable, await callRoute(rows.GET, mobileApi.readSharedTable, { params: { table: 'clients' }, query: { offset: '0', limit: '50' } }))).toEqual({ columns: ['id'], rows: [{ id: 1 }], total: 1 })
    })
})
