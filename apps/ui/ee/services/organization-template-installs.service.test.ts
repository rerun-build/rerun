import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AGENCY_HOME, CLIENT, HAVRE, NORDLYS, organizationContext, organizationWorld, OWNER, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { EngineUnreachableError } from '@/lib/engine/client/errors'
import { AppError } from '@/lib/i18n/action-error'

import type { TemplateInstallPayload } from './organization-template-installs.service'

const mocks = vi.hoisted(() => ({ trigger: vi.fn(), install: vi.fn(), client: vi.fn() }))
vi.mock('@rerun/cloud/tasks', () => ({ triggerTask: mocks.trigger }))
vi.mock('@/lib/storage/private', () => ({ removePrivateFiles: vi.fn() }))
vi.mock('@/lib/templates/write', () => ({ uniqueTemplateSlug: vi.fn() }))
vi.mock('@/lib/templates/capture', () => ({ captureAgents: vi.fn(), planCapture: vi.fn() }))
vi.mock('@/lib/templates/install', () => ({ installTemplate: mocks.install }))
vi.mock('@/lib/templates/install-guard', () => ({ assertTemplateInstallable: vi.fn() }))
vi.mock('./organization-staff.service', () => ({ joinOrganizationWorkspaceAsStaff: vi.fn() }))
vi.mock('@/ee/lib/organization-api/workspace-tools', () => ({ runAccountTool: vi.fn(), staffActor: (_ctx: unknown, workspaceId: number) => ({ kind: 'user', userId: 'staff', workspaceId, role: 'admin', boxScope: 'all', organizationStaff: true }) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: mocks.client }))

const { failTemplateInstall, listTemplateInstalls, readTemplateInstalls, runTemplateInstall, startTemplateInstalls } = await import('./organization-template-installs.service')

const DESK = '00000000-0000-4000-8000-00000000d001'
const THEIRS = '00000000-0000-4000-8000-00000000d002'
const GLOBEX = 21
const ago = (hours: number) => new Date(Date.now() - hours * 60 * 60_000).toISOString()
const HOURS_AGO = ago(2)

const template = (id: string, organizationId: string) => ({
    id,
    slug: `slug-${id.slice(-4)}`,
    title: 'Dental front desk',
    tagline: '',
    agents: [{ key: 'lea', name: 'Lea', role: 'Front desk' }],
    agent_archives: [],
    source_workspace_id: AGENCY_HOME,
    organization_id: organizationId,
    organization_reach: 'internal',
    organization_workspace_ids: [],
    chief_of_staff_install: null,
    origin_template_id: null,
    updated_at: '2026-12-02T00:00:00.000Z',
})

let world: OrganizationWorld
let ctx: ReturnType<typeof organizationContext>

const rows = () => world.rows('organization_template_installs')
const rowOf = (workspaceId: number) => rows().find(row => row.workspace_id === workspaceId)
const clientRow = (id: number) => world.rows('workspaces').find(row => row.id === id)!
const payloads = () => mocks.trigger.mock.calls.map(([, payload]) => payload as TemplateInstallPayload)
const started = () => payloads().map(({ workspaceId }) => workspaceId)

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    world = organizationWorld({
        workspaces: [workspaceRow(CLIENT, { name: 'Acme' }), workspaceRow(GLOBEX, { name: 'Globex' }), workspaceRow(RIVAL_WORKSPACE, { organization_id: HAVRE })],
        templates: [template(DESK, NORDLYS), template(THEIRS, HAVRE)],
        spaces: [
            { id: 'box-acme', workspace_id: CLIENT, name: 'Front', created_at: '2026-12-01T00:00:00.000Z' },
            { id: 'box-globex', workspace_id: GLOBEX, name: 'Front', created_at: '2026-12-01T00:00:00.000Z' },
        ],
        organization_template_installs: [],
    })
    ctx = organizationContext(world)
    mocks.client.mockReturnValue(world.client)
    mocks.trigger.mockResolvedValue({ id: 'run' })
    mocks.install.mockImplementation(async (_client: unknown, _slug: string, { workspaceId }: { workspaceId: number }) => {
        world.rows('agents').push({ id: `new-${workspaceId}`, workspace_id: workspaceId, kind: 'coworker', template_id: DESK })
        return { imported: 1, inactive: 0, agentIds: [`new-${workspaceId}`], failed: [], warnings: [], alreadyInstalled: false }
    })
})

describe('startTemplateInstalls', () => {
    it('starts one run per client, on behalf of who asked', async () => {
        const installs = await startTemplateInstalls(ctx, DESK, [CLIENT, GLOBEX], { keepRoutinesOff: true })
        expect(installs).toEqual([
            { workspaceId: CLIENT, status: 'waiting', problem: null },
            { workspaceId: GLOBEX, status: 'waiting', problem: null },
        ])
        expect(started()).toEqual([CLIENT, GLOBEX])
        expect(payloads()[0]).toMatchObject({ organizationId: NORDLYS, userId: OWNER, templateId: DESK, keepRoutinesOff: true })
    })

    it('leaves a client that has it, or that it is on its way to, as it is', async () => {
        world.rows('agents').push({ id: 'lea', workspace_id: CLIENT, kind: 'coworker', template_id: DESK })
        await startTemplateInstalls(ctx, DESK, [CLIENT, GLOBEX])
        const again = await startTemplateInstalls(ctx, DESK, [CLIENT, GLOBEX])
        expect(started()).toEqual([GLOBEX])
        expect(again).toEqual([
            { workspaceId: CLIENT, status: 'installed', problem: null },
            { workspaceId: GLOBEX, status: 'waiting', problem: null },
        ])
    })

    it('starts a client once when two requests ask at the same time', async () => {
        await Promise.all([startTemplateInstalls(ctx, DESK, [CLIENT]), startTemplateInstalls(ctx, DESK, [CLIENT])])
        expect(started()).toEqual([CLIENT])
        expect(rows()).toHaveLength(1)
    })

    it('refuses a client of another organization, and starts none of the others', async () => {
        await expect(startTemplateInstalls(ctx, DESK, [CLIENT, RIVAL_WORKSPACE])).rejects.toMatchObject({ code: 'workspaceNotFound' })
        await expect(startTemplateInstalls(ctx, THEIRS, [CLIENT])).rejects.toMatchObject({ code: 'templateNotFoundDot' })
        expect(mocks.trigger).not.toHaveBeenCalled()
        expect(rows()).toHaveLength(0)
    })

    it.each([
        ['archived', () => Object.assign(clientRow(CLIENT), { organization_archived_at: HOURS_AGO })],
        ['suspended', () => Object.assign(clientRow(CLIENT), { subscription_status: 'canceled' })],
        ['restoring', () => Object.assign(clientRow(CLIENT), { boxes_archived_at: HOURS_AGO })],
        ['machine', () => world.rows('engine_pool').push({ claimed_by_workspace_id: CLIENT, status: 'error' })],
    ])('says why it cannot reach a client (%s), and goes on with the others', async (problem, arrange) => {
        arrange()
        const installs = await startTemplateInstalls(ctx, DESK, [CLIENT, GLOBEX])
        expect(installs).toContainEqual({ workspaceId: CLIENT, status: 'failed', problem })
        expect(started()).toEqual([GLOBEX])
    })

    it('tries again a client it failed in, under a run of its own', async () => {
        await startTemplateInstalls(ctx, DESK, [CLIENT])
        const [first] = payloads()
        await failTemplateInstall(first)
        expect(await listTemplateInstalls(ctx, DESK)).toEqual([{ workspaceId: CLIENT, status: 'failed', problem: 'failed' }])

        await startTemplateInstalls(ctx, DESK, [CLIENT])
        expect(payloads()).toHaveLength(2)
        expect(payloads()[1].runId).not.toBe(first.runId)
        expect(rowOf(CLIENT)).toMatchObject({ status: 'waiting', run_id: payloads()[1].runId })
    })

    it('says a run that did not start, instead of leaving it on its way', async () => {
        mocks.trigger.mockRejectedValueOnce(new Error('no worker'))
        expect(await startTemplateInstalls(ctx, DESK, [CLIENT])).toEqual([{ workspaceId: CLIENT, status: 'failed', problem: 'stopped' }])
    })
})

describe('readTemplateInstalls', () => {
    const leftAlone = (times: { started_at: string | null; updated_at: string }) => rows().push({ template_id: DESK, workspace_id: CLIENT, organization_id: NORDLYS, run_id: 'old', status: 'waiting', reason: null, ...times })

    it('waits a day for one still in the queue', async () => {
        leftAlone({ started_at: null, updated_at: HOURS_AGO })
        expect((await readTemplateInstalls(ctx)).get(DESK)).toEqual([{ workspaceId: CLIENT, status: 'waiting', problem: null }])
        rows()[0]!.updated_at = ago(25)
        expect((await readTemplateInstalls(ctx)).get(DESK)).toEqual([{ workspaceId: CLIENT, status: 'failed', problem: 'stopped' }])
    })

    it('reads one left without news as stopped, which can be asked for again', async () => {
        leftAlone({ started_at: HOURS_AGO, updated_at: HOURS_AGO })
        expect((await readTemplateInstalls(ctx)).get(DESK)).toEqual([{ workspaceId: CLIENT, status: 'failed', problem: 'stopped' }])
        await startTemplateInstalls(ctx, DESK, [CLIENT])
        expect(started()).toEqual([CLIENT])
    })
})

describe('runTemplateInstall', () => {
    const begin = async () => {
        await startTemplateInstalls(ctx, DESK, [CLIENT])
        return payloads()[0]
    }

    it('installs it, then the client counts among those that have it', async () => {
        const payload = await begin()
        await runTemplateInstall(payload)
        expect(mocks.install).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.any(String), expect.objectContaining({ workspaceId: CLIENT, spaceId: 'box-acme' }))
        expect(rows()).toHaveLength(0)
        expect(await listTemplateInstalls(ctx, DESK)).toEqual([{ workspaceId: CLIENT, status: 'installed', problem: null }])
    })

    it('says a team is incomplete, even though the client has a part of it', async () => {
        const payload = await begin()
        mocks.install.mockImplementationOnce(async () => {
            world.rows('agents').push({ id: 'half', workspace_id: CLIENT, kind: 'coworker', template_id: DESK })
            return { imported: 1, inactive: 0, agentIds: ['half'], failed: ['Lea'], warnings: [], alreadyInstalled: false }
        })
        await runTemplateInstall(payload)
        expect(rowOf(CLIENT)).toMatchObject({ status: 'failed', reason: 'partial', started_at: expect.any(String) })
        expect(await listTemplateInstalls(ctx, DESK)).toEqual([{ workspaceId: CLIENT, status: 'failed', problem: 'partial' }])
    })

    it('does nothing when it runs a second time', async () => {
        const payload = await begin()
        await runTemplateInstall(payload)
        await runTemplateInstall(payload)
        expect(mocks.install).toHaveBeenCalledTimes(1)
    })

    it('throws what another attempt may get past, and keeps the reason for the last one', async () => {
        const payload = await begin()
        mocks.install.mockRejectedValueOnce(new EngineUnreachableError(new Error('timeout')))
        await expect(runTemplateInstall(payload)).rejects.toThrow()
        expect(rowOf(CLIENT)).toMatchObject({ status: 'waiting', reason: 'machine' })
        await failTemplateInstall(payload)
        expect(await listTemplateInstalls(ctx, DESK)).toEqual([{ workspaceId: CLIENT, status: 'failed', problem: 'machine' }])
    })

    it('stops at once on a refusal another attempt would meet again', async () => {
        const payload = await begin()
        mocks.install.mockRejectedValueOnce(new AppError('keepOffNeedsUpdate'))
        await runTemplateInstall(payload)
        expect(rowOf(CLIENT)).toMatchObject({ status: 'failed', reason: 'outdated' })
    })

    it('stops for a client archived since, and for someone who left the team', async () => {
        const payload = await begin()
        clientRow(CLIENT).organization_archived_at = HOURS_AGO
        await runTemplateInstall(payload)
        expect(rowOf(CLIENT)).toMatchObject({ status: 'failed', reason: 'archived' })

        clientRow(CLIENT).organization_archived_at = null
        await startTemplateInstalls(ctx, DESK, [CLIENT])
        world.tables.organization_members = []
        await runTemplateInstall(payloads()[1])
        expect(rowOf(CLIENT)).toMatchObject({ status: 'failed', reason: 'stopped' })
        expect(mocks.install).not.toHaveBeenCalled()
    })
})
