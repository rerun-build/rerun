import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AGENCY_HOME, CLIENT, HAVRE, NORDLYS, organizationContext, organizationRow, organizationWorld, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'

const mocks = vi.hoisted(() => ({ capture: vi.fn(), plan: vi.fn(), install: vi.fn(), guard: vi.fn(), join: vi.fn(), tool: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/templates/capture', () => ({ captureAgents: mocks.capture, planCapture: mocks.plan }))
vi.mock('@/lib/templates/install', () => ({ installTemplate: mocks.install }))
vi.mock('@/lib/templates/install-guard', () => ({ assertTemplateInstallable: mocks.guard }))
vi.mock('@/lib/storage/private', () => ({ removePrivateFiles: mocks.remove }))
vi.mock('@/lib/templates/write', () => ({ uniqueTemplateSlug: async (_client: unknown, base: string) => base }))
vi.mock('./organization-staff.service', () => ({ joinOrganizationWorkspaceAsStaff: mocks.join }))
vi.mock('@/ee/lib/organization-api/workspace-tools', () => ({
    runAccountTool: mocks.tool,
    staffActor: (_ctx: unknown, workspaceId: number) => ({ kind: 'user', userId: 'staff', workspaceId, role: 'admin', boxScope: 'all', organizationStaff: true }),
}))

const { createOrganizationTemplate, deleteOrganizationTemplate, installOrganizationTemplates, listOrganizationTemplates, recaptureOrganizationTemplate, updateOrganizationTemplate } = await import('./organization-templates.service')

const DESK = '00000000-0000-4000-8000-00000000d001'
const THEIRS = '00000000-0000-4000-8000-00000000d002'
const ADA = '00000000-0000-4000-8000-00000000a0da'
const BOB = '00000000-0000-4000-8000-00000000a0b0'

function template(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        slug: `slug-${id.slice(-4)}`,
        title: 'Dental front desk',
        tagline: 'Books appointments',
        agents: [{ key: 'lea', name: 'Lea', role: 'Front desk' }],
        agent_archives: [{ agentKey: 'lea', engineAgentId: 'e-lea', path: `archives/${id}/lea.tar.gz`, bytes: 10, capturedAt: '2026-12-01T00:00:00.000Z' }],
        source_workspace_id: AGENCY_HOME,
        organization_id: NORDLYS,
        organization_reach: 'internal',
        organization_workspace_ids: [],
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-02T00:00:00.000Z',
        ...overrides,
    }
}

let world: OrganizationWorld
let ctx: ReturnType<typeof organizationContext>

beforeEach(() => {
    vi.clearAllMocks()
    world = organizationWorld({
        organizations: [organizationRow(), organizationRow({ id: HAVRE, slug: 'havre', name: 'Havre' })],
        // The agency's own workspace is one of its organization here, where its coworkers are set up.
        workspaces: [workspaceRow(AGENCY_HOME), workspaceRow(CLIENT, { name: 'Acme' }), workspaceRow(RIVAL_WORKSPACE, { organization_id: HAVRE })],
        templates: [template(DESK), template(THEIRS, { organization_id: HAVRE })],
        agents: [
            { id: ADA, workspace_id: AGENCY_HOME, kind: 'coworker', space_id: 'box-home', engine_agent_id: 'e-ada', template_id: null },
            { id: BOB, workspace_id: AGENCY_HOME, kind: 'coworker', space_id: 'box-home', engine_agent_id: 'e-bob', template_id: null },
            { id: 'installed-1', workspace_id: CLIENT, kind: 'coworker', space_id: 'box-client', engine_agent_id: 'e-1', template_id: DESK },
            { id: 'installed-2', workspace_id: CLIENT, kind: 'coworker', space_id: 'box-client', engine_agent_id: 'e-2', template_id: DESK },
        ],
        spaces: [{ id: 'box-client', workspace_id: CLIENT, name: 'Front', created_at: '2026-12-01T00:00:00.000Z' }],
    })
    ctx = organizationContext(world)
    mocks.capture.mockResolvedValue({ captured: 1, warnings: [] })
    mocks.plan.mockImplementation(async (_client: unknown, _space: string, ids: string[]) => ids.map(id => ({ agentRowId: id, files: [{ path: 'memory/notes.md', defaultExcluded: true }] })))
    mocks.install.mockResolvedValue({ imported: 1, inactive: 0, agentIds: ['new-1'], failed: [], warnings: [], alreadyInstalled: false })
    mocks.remove.mockResolvedValue(undefined)
})

describe('listOrganizationTemplates', () => {
    it('lists the templates of its organization only, with the workspaces that installed each', async () => {
        const templates = await listOrganizationTemplates(ctx)
        expect(templates.map(({ id, name, installCount, reach }) => ({ id, name, installCount, reach }))).toEqual([{ id: DESK, name: 'Dental front desk', installCount: 1, reach: { kind: 'internal' } }])
    })

    it('leaves out a workspace deleted since it was offered to', async () => {
        world.rows('templates').find(row => row.id === DESK)!.organization_reach = 'chosen'
        world.rows('templates').find(row => row.id === DESK)!.organization_workspace_ids = [CLIENT, 999_999]
        const [desk] = await listOrganizationTemplates(ctx)
        expect(desk.reach).toEqual({ kind: 'chosen', workspaceIds: [CLIENT] })
    })

    it('dates it by its last capture, not by its last edit', async () => {
        await updateOrganizationTemplate(ctx, DESK, { name: 'Front desk' })
        const [desk] = await listOrganizationTemplates(ctx)
        expect(desk.capturedAt).toBe('2026-12-01T00:00:00.000Z')
    })
})

describe('createOrganizationTemplate', () => {
    it('captures the coworkers, internal until they are in, then offers it as asked', async () => {
        const created = await createOrganizationTemplate(ctx, { name: 'Listing writer', description: '', reach: { kind: 'all' }, capture: { workspaceId: AGENCY_HOME, coworkerIds: [ADA, BOB] } })
        const row = world.rows('templates').find(candidate => candidate.id === created.id)!
        expect(row).toMatchObject({ title: 'Listing writer', status: 'published', pricing_model: 'free', show_in_library: false, show_in_marketplace: false, organization_reach: 'all', source_workspace_id: AGENCY_HOME })
        expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(expect.anything(), row.slug, 'box-home', [
            { agentRowId: ADA, exclude: ['memory/notes.md'] },
            { agentRowId: BOB, exclude: ['memory/notes.md'] },
        ], { replace: true })
    })

    it('refuses a coworker of another workspace, and leaves no template behind', async () => {
        await expect(createOrganizationTemplate(ctx, { name: 'X', description: '', reach: { kind: 'internal' }, capture: { workspaceId: AGENCY_HOME, coworkerIds: ['installed-1'] } })).rejects.toMatchObject({ code: 'coworkerNotFound' })
        expect(world.rows('templates')).toHaveLength(2)
    })

    it('takes the template back when the capture fails', async () => {
        mocks.capture.mockRejectedValueOnce(new Error('engine down'))
        await expect(createOrganizationTemplate(ctx, { name: 'X', description: '', reach: { kind: 'internal' }, capture: { workspaceId: AGENCY_HOME, coworkerIds: [ADA] } })).rejects.toThrow('engine down')
        expect(world.rows('templates')).toHaveLength(2)
    })

    it('refuses to offer it to a workspace of another organization', async () => {
        await expect(createOrganizationTemplate(ctx, { name: 'X', description: '', reach: { kind: 'chosen', workspaceIds: [RIVAL_WORKSPACE] }, capture: { workspaceId: AGENCY_HOME, coworkerIds: [ADA] } })).rejects.toMatchObject({ code: 'workspaceNotFound' })
        expect(mocks.capture).not.toHaveBeenCalled()
    })
})

describe("the Chief of Staff's install instructions", () => {
    it('are kept with the template, and read back to prefill the next capture', async () => {
        const created = await createOrganizationTemplate(ctx, { name: 'Welcome', description: '', reach: { kind: 'internal' }, capture: { workspaceId: AGENCY_HOME, coworkerIds: [ADA] }, chiefOfStaffInstall: '  Ask A or B.  ' })
        expect(world.rows('templates').find(row => row.id === created.id)).toMatchObject({ chief_of_staff_install: 'Ask A or B.' })
        expect(created.chiefOfStaffInstall).toBe('Ask A or B.')
    })

    it('are cleared by a capture that answers no, and left alone by one that does not ask', async () => {
        world.rows('templates').find(row => row.id === DESK)!.chief_of_staff_install = 'Ask A or B.'
        await recaptureOrganizationTemplate(ctx, DESK, { coworkerIds: [ADA] })
        expect(world.rows('templates').find(row => row.id === DESK)).toMatchObject({ chief_of_staff_install: 'Ask A or B.' })
        await recaptureOrganizationTemplate(ctx, DESK, { coworkerIds: [ADA], chiefOfStaffInstall: null })
        expect(world.rows('templates').find(row => row.id === DESK)).toMatchObject({ chief_of_staff_install: null })
    })
})

describe('the template of another organization', () => {
    it('reads as missing to every change', async () => {
        await expect(updateOrganizationTemplate(ctx, THEIRS, { name: 'Mine' })).rejects.toMatchObject({ code: 'templateNotFoundDot' })
        await expect(deleteOrganizationTemplate(ctx, THEIRS)).rejects.toMatchObject({ code: 'templateNotFoundDot' })
        await expect(recaptureOrganizationTemplate(ctx, THEIRS, { coworkerIds: [ADA] })).rejects.toMatchObject({ code: 'templateNotFoundDot' })
        await expect(installOrganizationTemplates(ctx, CLIENT, [{ id: THEIRS }])).rejects.toMatchObject({ code: 'templateNotFoundDot' })
        expect(world.rows('templates').find(row => row.id === THEIRS)).toMatchObject({ title: 'Dental front desk' })
    })
})

describe('updateOrganizationTemplate', () => {
    it('writes the reach, a list without twice the same workspace', async () => {
        const updated = await updateOrganizationTemplate(ctx, DESK, { reach: { kind: 'chosen', workspaceIds: [CLIENT, CLIENT] } })
        expect(updated.reach).toEqual({ kind: 'chosen', workspaceIds: [CLIENT] })
        expect(world.rows('templates').find(row => row.id === DESK)).toMatchObject({ organization_reach: 'chosen', organization_workspace_ids: [CLIENT] })
    })
})

describe('deleteOrganizationTemplate', () => {
    it('deletes the row and its archives, and leaves the coworkers installed from it', async () => {
        await deleteOrganizationTemplate(ctx, DESK)
        expect(world.rows('templates').map(row => row.id)).toEqual([THEIRS])
        expect(mocks.remove).toHaveBeenCalledWith(expect.anything(), expect.any(String), [`archives/${DESK}/lea.tar.gz`])
        expect(world.rows('agents').filter(agent => agent.template_id === DESK)).toHaveLength(2)
    })
})

describe('installOrganizationTemplates', () => {
    it('installs as the team in the first Box, whoever the template is offered to', async () => {
        const installed = await installOrganizationTemplates(ctx, CLIENT, [{ id: DESK }])
        expect(installed).toEqual([{ templateId: DESK, coworkerIds: ['new-1'], alreadyInstalled: false, failed: [] }])
        expect(mocks.guard).toHaveBeenCalledWith(expect.anything(), expect.any(String), expect.objectContaining({ workspaceId: CLIENT, organizationStaff: true }))
        expect(mocks.install).toHaveBeenCalledWith(expect.anything(), expect.any(String), expect.objectContaining({ workspaceId: CLIENT, spaceId: 'box-client' }))
    })

    it('hands over what each template keeps off', async () => {
        await installOrganizationTemplates(ctx, CLIENT, [{ id: DESK, keepRoutinesOff: true }])
        expect(mocks.install).toHaveBeenCalledWith(expect.anything(), expect.any(String), expect.objectContaining({ keepRoutinesOff: true, keepWebhooksOff: undefined }))
    })

    it('refuses a Box the workspace does not have', async () => {
        await expect(installOrganizationTemplates(ctx, CLIENT, [{ id: DESK, box: 'Sales' }])).rejects.toMatchObject({ code: 'boxNotFound' })
        expect(mocks.install).not.toHaveBeenCalled()
    })

    it('makes a Box first in a workspace that has none', async () => {
        world.rows('spaces').length = 0
        mocks.tool.mockImplementation(async () => {
            world.rows('spaces').push({ id: 'box-made', workspace_id: CLIENT, name: 'Dental front desk', created_at: '2026-12-03T00:00:00.000Z' })
            return { created: ['Dental front desk'] }
        })
        await installOrganizationTemplates(ctx, CLIENT, [{ id: DESK }])
        expect(mocks.tool).toHaveBeenCalledWith(ctx, 'write', CLIENT, 'create_boxes', { names: ['Dental front desk'] })
        expect(mocks.install).toHaveBeenCalledWith(expect.anything(), expect.any(String), expect.objectContaining({ spaceId: 'box-made' }))
    })

    it('refuses a workspace of another organization', async () => {
        await expect(installOrganizationTemplates(ctx, RIVAL_WORKSPACE, [{ id: DESK }])).rejects.toMatchObject({ code: 'workspaceNotFound' })
    })
})

