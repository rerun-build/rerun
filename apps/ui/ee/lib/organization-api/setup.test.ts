import type { WorkspaceSetup } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { memoryDatabase, type MemoryDatabase } from '@/ee/test/memory-database'
import { API_ORGANIZATION, API_USER, apiCall } from '@/ee/test/organization-api-call'

const mocks = vi.hoisted(() => ({ db: null as unknown as { client: unknown }, context: vi.fn(), tool: vi.fn(), emit: vi.fn(), trigger: vi.fn(), install: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => mocks.db.client }))
vi.mock('@/ee/services/organization-context.service', () => ({ organizationContextFor: mocks.context }))
vi.mock('./workspace-tools', () => ({ runAccountTool: mocks.tool }))
vi.mock('@/lib/webhooks/emit', () => ({ emitWebhookEvent: mocks.emit }))
vi.mock('@rerun/cloud/tasks', () => ({ triggerTask: mocks.trigger }))
vi.mock('@/ee/services/organization-templates.service', () => ({ installOrganizationTemplates: mocks.install }))

const { failWorkspaceSetup, runWorkspaceSetup, startWorkspaceSetup, WORKSPACE_SETUP_TASK } = await import('./setup')

const WORKSPACE = 1001
const ctx = apiCall().ctx

let db: MemoryDatabase
let spaces = 0

const setupOf = () => db.rows('workspaces')[0].organization_setup as WorkspaceSetup | null
const stepsOf = () => Object.fromEntries((setupOf()?.steps ?? []).map(step => [step.name, step.status]))
const payload = (spec: { boxes?: { name: string }[]; coworkers?: { name: string; box: string; soul?: string }[]; templates?: { id: string; box?: string }[] }) => ({ boxes: [], coworkers: [], ...spec, organizationId: API_ORGANIZATION, userId: API_USER, workspaceId: WORKSPACE })
const toolCalls = () => mocks.tool.mock.calls.map(([, , , name, args]) => [name, args])

function open(setup: WorkspaceSetup | null = null, existingBoxes: string[] = [], existingCoworkers: { name: string; box: string }[] = []) {
    const boxes = existingBoxes.map(name => ({ id: `space-${++spaces}`, workspace_id: WORKSPACE, name, created_at: `2026-12-01T00:00:0${spaces}.000Z` }))
    db = memoryDatabase({
        workspaces: [{ id: WORKSPACE, organization_setup: setup }],
        spaces: boxes,
        agents: existingCoworkers.map((coworker, index) => ({ id: `agent-${index}`, workspace_id: WORKSPACE, kind: 'coworker', name: coworker.name, space_id: boxes.find(box => box.name === coworker.box)?.id ?? null })),
    })
    mocks.db = db
}

const STOPPED_AT = '2026-12-01T00:00:00.000Z'

beforeEach(() => {
    vi.clearAllMocks()
    open()
    mocks.context.mockResolvedValue(ctx)
    mocks.emit.mockResolvedValue(undefined)
    mocks.trigger.mockResolvedValue({ id: 'run_1' })
    mocks.install.mockResolvedValue([{ failed: [] }])
    mocks.tool.mockImplementation(async (_ctx: unknown, _access: unknown, workspaceId: number, name: string, args: { names?: string[] }) => {
        if (name === 'create_boxes') {
            for (const box of args.names ?? []) db.rows('spaces').push({ id: `space-${++spaces}`, workspace_id: workspaceId, name: box, created_at: new Date(Date.now() + spaces).toISOString() })
            return { created: args.names, failed: [] }
        }
        return { ok: true }
    })
})

describe('startWorkspaceSetup', () => {
    it('writes every step as pending, then starts the task once for the workspace', async () => {
        await startWorkspaceSetup(ctx, WORKSPACE, { boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }] })
        expect(setupOf()).toMatchObject({ status: 'pending', steps: [{ name: 'boxes', status: 'pending' }, { name: 'coworker:1:Ada', status: 'pending' }] })
        expect(mocks.trigger).toHaveBeenCalledWith(WORKSPACE_SETUP_TASK, payload({ boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }] }), { idempotencyKey: `workspace-setup:${WORKSPACE}` })
    })

    it('fails every step, and says so to the webhooks, when the task cannot start', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.trigger.mockRejectedValue(new Error('trigger down'))
        await startWorkspaceSetup(ctx, WORKSPACE, { boxes: [{ name: 'Sales' }], coworkers: [] })
        expect(setupOf()).toMatchObject({ status: 'failed', steps: [{ name: 'boxes', status: 'failed', error: expect.stringContaining('could not start') }] })
        expect(mocks.emit).toHaveBeenCalledWith(WORKSPACE, expect.objectContaining({ type: 'workspace.setup_failed' }), { waitForFirstAttempt: true })
    })
})

describe('runWorkspaceSetup', () => {
    it('creates the Boxes, then each coworker in the Box its name names, and tells the webhooks it is ready', async () => {
        const done = await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }, { name: 'Ops' }], coworkers: [{ name: 'Ada', box: ' sales ', soul: 'Sells' }, { name: 'Bob', box: 'Ops' }] }))
        const [sales, ops] = db.rows('spaces').map(space => space.id)
        expect(toolCalls()).toEqual([
            ['create_boxes', { names: ['Sales', 'Ops'] }],
            ['create_agent', { name: 'Ada', soul: 'Sells', spaceId: sales }],
            ['create_agent', { name: 'Bob', spaceId: ops }],
        ])
        expect(done.status).toBe('ready')
        expect(setupOf()).toMatchObject({ status: 'ready' })
        expect(stepsOf()).toEqual({ boxes: 'ready', 'coworker:1:Ada': 'ready', 'coworker:2:Bob': 'ready' })
        expect(mocks.emit).toHaveBeenCalledExactlyOnceWith(WORKSPACE, { type: 'workspace.ready', dedupKey: `workspace-setup:${WORKSPACE}:ready`, data: { setup: expect.objectContaining({ status: 'ready' }) } }, { waitForFirstAttempt: true })
    })

    it('fails the step of a coworker whose Box does not exist, and goes on with the others', async () => {
        open(null, ['Ops'])
        const done = await runWorkspaceSetup(payload({ coworkers: [{ name: 'Ada', box: 'Nowhere' }, { name: 'Bob', box: 'Ops' }] }))
        expect(done.steps).toEqual([
            { name: 'coworker:1:Ada', status: 'failed', error: 'There is no Box named "Nowhere" in this workspace.' },
            { name: 'coworker:2:Bob', status: 'ready' },
        ])
        expect(done.status).toBe('failed')
        expect(mocks.emit).toHaveBeenCalledWith(WORKSPACE, expect.objectContaining({ type: 'workspace.setup_failed', dedupKey: `workspace-setup:${WORKSPACE}:failed` }), { waitForFirstAttempt: true })
    })

    it('uses a Box the workspace already had', async () => {
        open(null, ['Support'])
        const done = await runWorkspaceSetup(payload({ coworkers: [{ name: 'Ada', box: 'support' }] }))
        expect(toolCalls()).toEqual([['create_agent', { name: 'Ada', spaceId: db.rows('spaces')[0].id }]])
        expect(done.status).toBe('ready')
    })

    it('keeps the reason of a step that failed, and of the Boxes that could not be made', async () => {
        mocks.tool.mockImplementation(async (_ctx: unknown, _access: unknown, _id: number, name: string) => {
            if (name === 'create_boxes') return { created: [], failed: [{ name: 'Sales', error: 'Name taken' }] }
            throw new Error('The model is not available')
        })
        open(null, ['Ops'])
        const done = await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Bob', box: 'Ops' }] }))
        expect(done.steps).toEqual([
            { name: 'boxes', status: 'failed', error: 'Sales: Name taken' },
            { name: 'coworker:1:Bob', status: 'failed', error: 'The model is not available' },
        ])
    })

    it('skips what is ready when it runs again, and does again what failed', async () => {
        open({ status: 'failed', steps: [{ name: 'boxes', status: 'ready' }, { name: 'coworker:1:Ada', status: 'ready' }, { name: 'coworker:2:Bob', status: 'failed', error: 'down' }], updatedAt: '2026-12-01T00:00:00.000Z' }, ['Sales'])
        const done = await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }, { name: 'Bob', box: 'Sales' }] }))
        expect(toolCalls()).toEqual([['create_agent', { name: 'Bob', spaceId: db.rows('spaces')[0].id }]])
        expect(done.status).toBe('ready')
        expect(done.steps.find(step => step.name === 'coworker:2:Bob')).toEqual({ name: 'coworker:2:Bob', status: 'ready' })
    })

    it('only makes the Boxes that are missing when it was stopped while creating them', async () => {
        open({ status: 'running', steps: [{ name: 'boxes', status: 'running' }], updatedAt: STOPPED_AT }, ['Sales'])
        const done = await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }, { name: 'Ops' }] }))
        expect(toolCalls()).toEqual([['create_boxes', { names: ['Ops'] }]])
        expect(db.rows('spaces').map(space => space.name)).toEqual(['Sales', 'Ops'])
        expect(done.status).toBe('ready')
    })

    it('creates no Box when they were all made before it was stopped', async () => {
        open({ status: 'running', steps: [{ name: 'boxes', status: 'running' }], updatedAt: STOPPED_AT }, ['Sales', 'Ops'])
        const done = await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }, { name: ' ops ' }] }))
        expect(mocks.tool).not.toHaveBeenCalled()
        expect(done).toMatchObject({ status: 'ready', steps: [{ name: 'boxes', status: 'ready' }] })
    })

    it('does not make again the coworker it was stopped on, once that coworker is in its Box', async () => {
        open({ status: 'running', steps: [{ name: 'coworker:1:Ada', status: 'running' }, { name: 'coworker:2:Bob', status: 'pending' }], updatedAt: STOPPED_AT }, ['Sales'], [{ name: 'Ada', box: 'Sales' }])
        const done = await runWorkspaceSetup(payload({ coworkers: [{ name: 'Ada', box: 'Sales' }, { name: 'Bob', box: 'Sales' }] }))
        expect(toolCalls()).toEqual([['create_agent', { name: 'Bob', spaceId: db.rows('spaces')[0].id }]])
        expect(done.status).toBe('ready')
    })

    it('makes the coworker it was stopped on when that coworker is not there yet', async () => {
        open({ status: 'running', steps: [{ name: 'coworker:1:Ada', status: 'running' }], updatedAt: STOPPED_AT }, ['Sales', 'Ops'], [{ name: 'Ada', box: 'Ops' }])
        const done = await runWorkspaceSetup(payload({ coworkers: [{ name: 'Ada', box: 'Sales' }] }))
        expect(toolCalls()).toEqual([['create_agent', { name: 'Ada', spaceId: db.rows('spaces')[0].id }]])
        expect(done.status).toBe('ready')
    })

    it('fails what is left once the person who started it left the organization', async () => {
        mocks.context.mockResolvedValue(null)
        open({ status: 'running', steps: [{ name: 'boxes', status: 'ready' }, { name: 'coworker:1:Ada', status: 'pending' }], updatedAt: '2026-12-01T00:00:00.000Z' })
        const done = await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }] }))
        expect(mocks.tool).not.toHaveBeenCalled()
        expect(done).toMatchObject({ status: 'failed', steps: [{ name: 'boxes', status: 'ready' }, { name: 'coworker:1:Ada', status: 'failed', error: expect.stringContaining('left the organization') }] })
        expect(mocks.emit).toHaveBeenCalledWith(WORKSPACE, expect.objectContaining({ type: 'workspace.setup_failed' }), { waitForFirstAttempt: true })
    })
})

const DESK = '11111111-1111-4111-8111-111111111111'
const LISTING = '22222222-2222-4222-8222-222222222222'

describe('the templates of a setup', () => {
    it('writes a step for each template, after the Boxes and the coworkers', async () => {
        await startWorkspaceSetup(ctx, WORKSPACE, { boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }], templates: [{ id: DESK }] })
        expect(setupOf()?.steps.map(step => step.name)).toEqual(['boxes', 'coworker:1:Ada', `template:1:${DESK}`])
    })

    it('installs each template once the Boxes are made, in the Box it names', async () => {
        await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }], templates: [{ id: DESK }, { id: LISTING, box: 'Sales' }] }))
        expect(mocks.install.mock.calls.map(([, workspaceId, templates]) => [workspaceId, templates])).toEqual([
            [WORKSPACE, [{ id: DESK }]],
            [WORKSPACE, [{ id: LISTING, box: 'Sales' }]],
        ])
        expect(stepsOf()).toEqual({ boxes: 'ready', [`template:1:${DESK}`]: 'ready', [`template:2:${LISTING}`]: 'ready' })
        expect(setupOf()?.status).toBe('ready')
    })

    it('fails the step of a template that could not install, with its reason, and goes on', async () => {
        mocks.install.mockRejectedValueOnce(new Error('Template not found.'))
        await runWorkspaceSetup(payload({ templates: [{ id: DESK }, { id: LISTING }] }))
        expect(setupOf()?.steps).toEqual([
            { name: `template:1:${DESK}`, status: 'failed', error: 'Template not found.' },
            { name: `template:2:${LISTING}`, status: 'ready' },
        ])
        expect(setupOf()?.status).toBe('failed')
    })

    it('reads a payload written before templates could be asked for', async () => {
        await runWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }] }))
        expect(mocks.install).not.toHaveBeenCalled()
        expect(stepsOf()).toEqual({ boxes: 'ready' })
    })
})

describe('failWorkspaceSetup', () => {
    it('ends as failed a setup the task gave up on, and tells the webhooks', async () => {
        open({ status: 'running', steps: [{ name: 'boxes', status: 'ready' }, { name: 'coworker:1:Ada', status: 'running' }, { name: 'coworker:2:Bob', status: 'pending' }], updatedAt: STOPPED_AT })
        await failWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }, { name: 'Bob', box: 'Sales' }] }))
        expect(setupOf()).toMatchObject({
            status: 'failed',
            steps: [
                { name: 'boxes', status: 'ready' },
                { name: 'coworker:1:Ada', status: 'failed', error: expect.stringContaining('stopped') },
                { name: 'coworker:2:Bob', status: 'failed', error: expect.stringContaining('stopped') },
            ],
        })
        expect(mocks.emit).toHaveBeenCalledExactlyOnceWith(WORKSPACE, expect.objectContaining({ type: 'workspace.setup_failed', dedupKey: `workspace-setup:${WORKSPACE}:failed` }), { waitForFirstAttempt: true })
    })

    it('ends as ready a setup whose every step was done', async () => {
        open({ status: 'running', steps: [{ name: 'boxes', status: 'ready' }], updatedAt: STOPPED_AT })
        await failWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }] }))
        expect(setupOf()).toMatchObject({ status: 'ready' })
        expect(mocks.emit).toHaveBeenCalledExactlyOnceWith(WORKSPACE, expect.objectContaining({ type: 'workspace.ready' }), { waitForFirstAttempt: true })
    })

    it('leaves a setup that already ended as it is', async () => {
        open({ status: 'failed', steps: [{ name: 'boxes', status: 'failed', error: 'Name taken' }], updatedAt: STOPPED_AT })
        await failWorkspaceSetup(payload({ boxes: [{ name: 'Sales' }] }))
        expect(setupOf()).toEqual({ status: 'failed', steps: [{ name: 'boxes', status: 'failed', error: 'Name taken' }], updatedAt: STOPPED_AT })
        expect(mocks.emit).not.toHaveBeenCalled()
    })
})
