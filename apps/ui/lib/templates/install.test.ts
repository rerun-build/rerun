import { beforeEach, describe, expect, it, vi } from 'vitest'

const selectSingle = vi.fn()
const selectMany = vi.fn()
const selectMaybeSingle = vi.fn()
const importAgent = vi.fn()
const deriveUniqueHandles = vi.fn(async (_supabase: unknown, _workspaceId: number, names: string[]) => names.map(name => name.toLowerCase()))
const downloadPrivateFile = vi.fn(async () => new Blob(['archive']))

vi.mock('@/supabase/supabase-helpers', () => ({ selectSingle, selectMany, selectMaybeSingle }))
vi.mock('@/app/api/_services/agent.service', () => ({ importAgent, deriveUniqueHandles }))
const supportsImportKeepOff = vi.fn(async () => true)
vi.mock('@/lib/storage/private', () => ({ downloadPrivateFile }))
vi.mock('@/lib/engine/client', () => ({ supportsImportKeepOff }))
vi.mock('@/app/api/_services/space.service', () => ({ getSpaceConnection: async () => ({ baseUrl: 'http://box' }) }))
const handForemanInstall = vi.fn()
vi.mock('@/lib/foreman/profile', () => ({ handForemanInstall }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({ role: 'service' }) }))

const { installTemplate } = await import('./install')

const TEMPLATE = { id: 'template-1', title: 'Ad Remaker', organization_id: null as string | null, agents: [], agent_archives: [{ agentKey: 'ad-remaker', path: 'archives/ad-remaker.tar.gz', bytes: 1, capturedAt: '2026-10-01T00:00:00.000Z' }] }
const TARGET = { workspaceId: 13119, spaceId: 'space-1', actor: { kind: 'workspace' as const, workspaceId: 13119 } }

describe('installTemplate', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        selectSingle.mockResolvedValue({ data: TEMPLATE })
        selectMaybeSingle.mockResolvedValue({ data: null })
        importAgent.mockResolvedValue({ agent: { id: 'agent-new', disabled_at: null }, imported: { skippedPaths: [], triggers: [] } })
    })

    it('hands back the coworkers a workspace already has instead of installing the template again', async () => {
        selectMany.mockResolvedValue({ data: [{ id: 'agent-1' }] })

        const outcome = await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(outcome).toEqual({ imported: 0, inactive: 0, agentIds: ['agent-1'], failed: [], warnings: [], alreadyInstalled: true })
        expect(selectMany).toHaveBeenCalledWith({}, 'agents', ['id'], { workspace_id: 13119, template_id: 'template-1' }, { column: 'created_at' })
        expect(importAgent).not.toHaveBeenCalled()
    })

    it('installs a second team when the user asks to install the template again', async () => {
        selectMany.mockResolvedValue({ data: [{ id: 'agent-1' }] })

        const outcome = await installTemplate({} as never, 'ad-remaker', { ...TARGET, again: true })

        expect(outcome).toMatchObject({ imported: 1, agentIds: ['agent-new'], alreadyInstalled: false })
        expect(selectMany).not.toHaveBeenCalled()
        expect(importAgent).toHaveBeenCalled()
    })

    it('installs a template the workspace does not have yet', async () => {
        selectMany.mockResolvedValue({ data: [] })

        const outcome = await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(outcome).toMatchObject({ imported: 1, agentIds: ['agent-new'], alreadyInstalled: false })
        expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ templateId: 'template-1', workspaceId: 13119, spaceId: 'space-1', rerunTexts: true }))
    })

    it("hands the Chief of Staff the install instructions of an organization's template", async () => {
        selectMany.mockResolvedValue({ data: [] })
        selectSingle.mockResolvedValue({ data: { ...TEMPLATE, organization_id: 'org-1', chief_of_staff_install: ' Ask A or B. ' } })

        await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(handForemanInstall).toHaveBeenCalledExactlyOnceWith({ supabase: { role: 'service' }, workspace: { id: 13119 } }, { prompt: 'Ask A or B.', templateId: 'template-1' })
    })

    it('hands nothing over for a template of the catalogue, nor for one already installed', async () => {
        selectSingle.mockResolvedValue({ data: { ...TEMPLATE, chief_of_staff_install: 'Ask A or B.' } })
        selectMany.mockResolvedValue({ data: [] })
        await installTemplate({} as never, 'ad-remaker', TARGET)

        selectSingle.mockResolvedValue({ data: { ...TEMPLATE, organization_id: 'org-1', chief_of_staff_install: 'Ask A or B.' } })
        selectMany.mockResolvedValue({ data: [{ id: 'agent-1' }] })
        await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(handForemanInstall).not.toHaveBeenCalled()
    })

    it('says so when the instructions could not be handed over, and keeps the coworkers it installed', async () => {
        selectMany.mockResolvedValue({ data: [] })
        selectSingle.mockResolvedValue({ data: { ...TEMPLATE, organization_id: 'org-1', chief_of_staff_install: 'Ask A or B.' } })
        handForemanInstall.mockRejectedValueOnce(new Error('database down'))

        const outcome = await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(outcome).toMatchObject({ imported: 1, agentIds: ['agent-new'] })
        expect(outcome.warnings).toEqual([expect.stringContaining('database down')])
    })

    it('installs with everything switching on as before when nothing is kept off, without asking the box', async () => {
        selectMany.mockResolvedValue({ data: [] })

        await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ keepRoutinesOff: false, keepWebhooksOff: false, dropCommandServers: false }))
        expect(supportsImportKeepOff).not.toHaveBeenCalled()
    })

    it('hands each kind kept off to the engine on its own', async () => {
        selectMany.mockResolvedValue({ data: [] })

        await installTemplate({} as never, 'ad-remaker', { ...TARGET, keepRoutinesOff: true })

        expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ keepRoutinesOff: true, keepWebhooksOff: false }))
    })

    it('refuses to keep anything off on a box too old to honour it, before importing anyone', async () => {
        selectMany.mockResolvedValue({ data: [] })
        supportsImportKeepOff.mockResolvedValueOnce(false)

        await expect(installTemplate({} as never, 'ad-remaker', { ...TARGET, keepWebhooksOff: true })).rejects.toMatchObject({ code: 'keepOffNeedsUpdate' })
        expect(importAgent).not.toHaveBeenCalled()
    })

    it('leaves the words of an organization’s own template as it wrote them', async () => {
        selectMany.mockResolvedValue({ data: [] })
        selectSingle.mockResolvedValue({ data: { ...TEMPLATE, organization_id: 'org-nordlys' } })

        await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ rerunTexts: false }))
    })

    it('says the words of a copy of Rerun’s library under the brand of the workspace', async () => {
        selectMany.mockResolvedValue({ data: [] })
        selectSingle.mockResolvedValue({ data: { ...TEMPLATE, organization_id: 'org-nordlys', origin_template_id: 'template-of-rerun' } })

        await installTemplate({} as never, 'ad-remaker', TARGET)

        expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ rerunTexts: true }))
    })

    describe('the look it was captured with', () => {
        const IMAGE = { id: 'img-1', url: 'https://example.supabase.co/storage/v1/object/public/coworker-images/org-nordlys/library/a.webp' }
        const UPLOAD = { id: 'upload-1', url: 'https://example.supabase.co/storage/v1/object/public/coworker-images/org-nordlys/uploads/b.webp' }
        const BUDDY = { eyes: 'wink', mouth: 'smile', color: '#4fb800' }
        const withLook = (organizationId: string | null, look: unknown) => ({
            ...TEMPLATE,
            organization_id: organizationId,
            agents: [{ key: 'ad_remaker', name: 'Ad Remaker', look }],
            agent_archives: [{ ...TEMPLATE.agent_archives[0], agentKey: 'ad_remaker' }],
        })

        beforeEach(() => selectMany.mockResolvedValue({ data: [] }))

        it('keeps the picture when the template is installed in a workspace of its own organization', async () => {
            selectSingle.mockResolvedValue({ data: withLook('org-nordlys', { ...BUDDY, image: IMAGE, upload: UPLOAD }) })
            selectMaybeSingle.mockResolvedValue({ data: { organization_id: 'org-nordlys' } })

            await installTemplate({} as never, 'ad-remaker', TARGET)

            expect(selectMaybeSingle).toHaveBeenCalledWith({}, 'workspaces', ['organization_id'], { id: 13119 })
            expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ look: { ...BUDDY, image: IMAGE, upload: UPLOAD } }))
        })

        it('keeps only the buddy when the workspace belongs to another organization', async () => {
            selectSingle.mockResolvedValue({ data: withLook('org-nordlys', { ...BUDDY, image: IMAGE, upload: UPLOAD }) })
            selectMaybeSingle.mockResolvedValue({ data: { organization_id: 'org-other' } })

            await installTemplate({} as never, 'ad-remaker', TARGET)

            expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ look: BUDDY }))
        })

        it('installs one of Rerun’s templates with the buddy it was captured with', async () => {
            selectSingle.mockResolvedValue({ data: withLook(null, { ...BUDDY, image: IMAGE, upload: UPLOAD }) })
            selectMaybeSingle.mockResolvedValue({ data: { organization_id: null } })

            await installTemplate({} as never, 'ad-remaker', TARGET)

            expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ look: BUDDY }))
        })

        it('leaves the face to the new coworker when the template captured none', async () => {
            selectSingle.mockResolvedValue({ data: withLook('org-nordlys', undefined) })
            selectMaybeSingle.mockResolvedValue({ data: { organization_id: 'org-nordlys' } })

            await installTemplate({} as never, 'ad-remaker', TARGET)

            expect(importAgent).toHaveBeenCalledWith(expect.objectContaining({ look: null }))
        })
    })
})
