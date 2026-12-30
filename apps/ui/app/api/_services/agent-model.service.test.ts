import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { NO_BOX_BACKUPS, NO_BOX_ROUTES } from '@rerun/contracts'

const mocks = vi.hoisted(() => ({ getAgent: vi.fn(), listConnections: vi.fn(), patchAgent: vi.fn(), resolveRunTarget: vi.fn(), supportsModelRoutes: vi.fn(), selectMany: vi.fn(), emitCoworkerChange: vi.fn(), coworkerSpaceId: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveRunTarget: mocks.resolveRunTarget }))
vi.mock('@/app/api/_services/coworker-box.service', () => ({ coworkerSpaceId: mocks.coworkerSpaceId }))
vi.mock('@/lib/engine/client', () => ({ getAgent: mocks.getAgent, listConnections: mocks.listConnections, patchAgent: mocks.patchAgent, supportsModelRoutes: mocks.supportsModelRoutes }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ host: 'box' })) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: mocks.selectMany }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerChange: mocks.emitCoworkerChange }))
vi.mock('@/lib/i18n/recipient-locale', () => ({ recipientLocale: vi.fn(async () => 'en') }))
const readModelPins = vi.hoisted(() => vi.fn())
vi.mock('@/app/api/_services/model-pins.service', () => ({ readModelPins }))
// A workspace no organization runs: every Rerun model is offered.
vi.mock('@/ee/services/organization-workspace-models.service', () => ({
    assertModelOffered: vi.fn(async () => {}),
    withOrganizationCatalog: async (list: unknown) => list,
    workspaceCreditOf: async (workspace: WorkspaceContext['workspace']) => (await import('@/lib/engine/ai-sources')).rerunCreditOf(workspace),
}))
// Rerun Cloud's credit, whatever the build resolves @rerun/cloud/billing to.
vi.mock('@rerun/cloud/billing', async () => ({
    ...(await vi.importActual<object>('@/cloud-oss/billing')),
    BILLING_ENABLED: true,
    rerunCreditTotalMicros: (await vi.importActual<typeof import('@/ee/lib/billing/plans')>('@/ee/lib/billing/plans')).rerunCreditTotalMicros,
}))

const { enableSmartRoutingForAllCoworkers, readAgentModels, setAgentModel } = await import('./agent-model.service')

const ctx = { userId: 'u1', role: 'member', boxScope: 'all', workspace: { id: 7, subscription_status: 'active' } } as unknown as WorkspaceContext
const actor = { kind: 'user', userId: 'u1', workspaceId: 7, role: 'member', boxScope: 'all' }
const connection = (patch: object) => ({ id: 'claude', name: 'Claude', provider: 'claude-code', models: ['claude-opus-5-5'], extraModels: [], createdAt: '', connected: true, credentialRejected: false, planLimits: null, ...patch })

describe('agent models', () => {
    beforeEach(() => {
        Object.values(mocks).forEach(mock => mock.mockReset())
        mocks.resolveRunTarget.mockResolvedValue({ conn: { host: 'box' }, engineAgentId: 'eng-1' })
        mocks.coworkerSpaceId.mockResolvedValue(null)
        readModelPins.mockReset().mockResolvedValue([])
        mocks.listConnections.mockResolvedValue({ connections: [connection({}), connection({ id: 'rerun', name: 'Rerun', provider: 'openrouter', models: ['rerun-fast', 'rerun-max'] }), connection({ id: 'gone', connected: false })], default: null, backups: NO_BOX_BACKUPS, routes: NO_BOX_ROUTES, spaceRoutes: {} })
        mocks.getAgent.mockResolvedValue({ config: { connectionId: 'claude', model: 'claude-opus-5-5' }, resolvedConnectionId: 'claude', resolvedModel: 'claude-opus-5-5' })
    })

    it('lists the connected connections as the web picker does, Rerun first, with the pin and what runs', async () => {
        const models = await readAgentModels(ctx, 'a1')
        expect(models.groups.map(group => group.connectionId)).toEqual(['rerun', 'claude'])
        expect(models.pinned).toEqual({ connectionId: 'claude', model: 'claude-opus-5-5', effort: null })
        expect(models.resolved).toEqual({ connectionId: 'claude', model: 'claude-opus-5-5' })
        expect(models.boxDefault).toEqual({ connectionId: 'rerun', model: models.groups[0].defaultModel })
    })

    it("answers the caller's own pins, read for that member of the workspace", async () => {
        readModelPins.mockResolvedValue([{ connectionId: 'claude', model: 'claude-opus-5-5' }])
        expect((await readAgentModels(ctx, 'a1')).pinnedToTop).toEqual([{ connectionId: 'claude', model: 'claude-opus-5-5' }])
        expect(readModelPins).toHaveBeenCalledWith(undefined, { workspaceId: 7, userId: 'u1' })
    })

    it('still answers the picker, with no pins, when they cannot be read', async () => {
        readModelPins.mockRejectedValue(new Error('column "pinned_models" does not exist'))
        const models = await readAgentModels(ctx, 'a1')
        expect(models.pinnedToTop).toEqual([])
        expect(models.groups.length).toBeGreaterThan(0)
    })

    // A build in the stores greys a locked row and keeps it from being picked (RER-498).
    it('locks the Rerun models of a workspace whose plan carries no Rerun credit', async () => {
        const lifetime = { ...ctx, workspace: { ...ctx.workspace, plan: 'lifetime', rerun_budget_micros: 0, rerun_used_micros: 0, rerun_topup_micros: 0 } } as unknown as WorkspaceContext
        const groups = (await readAgentModels(lifetime, 'a1')).groups
        expect(groups.find(group => group.connectionId === 'rerun')!.models.every(model => model.locked === true)).toBe(true)
        expect(groups.find(group => group.connectionId === 'claude')!.models.some(model => model.locked)).toBe(false)
    })

    it('leaves the Rerun models open while the workspace holds some credit', async () => {
        const funded = { ...ctx, workspace: { ...ctx.workspace, rerun_budget_micros: 0, rerun_used_micros: 0, rerun_topup_micros: 2_000_000 } } as unknown as WorkspaceContext
        const rerun = (await readAgentModels(funded, 'a1')).groups.find(group => group.connectionId === 'rerun')!
        expect(rerun.models.some(model => model.locked)).toBe(false)
    })

    it("reads a coworker's models at the use level, and sets one only with coworkers.edit", async () => {
        await readAgentModels(ctx, 'a1')
        expect(mocks.resolveRunTarget).toHaveBeenLastCalledWith('a1', 'use', actor)
        await setAgentModel(ctx, 'a1', { connectionId: null, model: null })
        expect(mocks.resolveRunTarget).toHaveBeenLastCalledWith('a1', 'coworkers.edit', actor)
    })

    it('reads a coworker that follows the box as pinned to nothing', async () => {
        mocks.getAgent.mockResolvedValue({ config: { connectionId: 'claude', model: null }, resolvedConnectionId: 'rerun', resolvedModel: 'rerun-max' })
        expect((await readAgentModels(ctx, 'a1')).pinned).toBeNull()
    })

    it('pins a model with the provider of its connection', async () => {
        await setAgentModel(ctx, 'a1', { connectionId: 'rerun', model: 'rerun-fast' })
        expect(mocks.patchAgent).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', { connectionId: 'rerun', provider: 'openrouter', model: 'rerun-fast' })
    })

    it('reads the reasoning effort the coworker pinned with its model', async () => {
        mocks.getAgent.mockResolvedValue({ config: { connectionId: 'claude', model: 'claude-opus-5-5', effort: 'high' }, resolvedConnectionId: 'claude', resolvedModel: 'claude-opus-5-5' })
        expect((await readAgentModels(ctx, 'a1')).pinned).toEqual({ connectionId: 'claude', model: 'claude-opus-5-5', effort: 'high' })
    })

    it('pins a model with the reasoning effort picked for it, or back to the default one', async () => {
        await setAgentModel(ctx, 'a1', { connectionId: 'claude', model: 'claude-opus-5-5', effort: 'high' })
        expect(mocks.patchAgent).toHaveBeenLastCalledWith({ host: 'box' }, 'eng-1', { connectionId: 'claude', provider: 'claude-code', model: 'claude-opus-5-5', effort: 'high' })
        await setAgentModel(ctx, 'a1', { connectionId: 'claude', model: 'claude-opus-5-5', effort: null })
        expect(mocks.patchAgent).toHaveBeenLastCalledWith({ host: 'box' }, 'eng-1', { connectionId: 'claude', provider: 'claude-code', model: 'claude-opus-5-5', effort: null })
    })

    it('sends no effort for a build that names none, so the engine keeps or resets it as before', async () => {
        await setAgentModel(ctx, 'a1', { connectionId: 'claude', model: 'claude-opus-5-5' })
        expect(mocks.patchAgent.mock.lastCall?.[2]).not.toHaveProperty('effort')
    })

    it('refuses a connection the machine does not hold, or holds without its credential', async () => {
        await expect(setAgentModel(ctx, 'a1', { connectionId: 'gone', model: 'x' })).rejects.toMatchObject({ status: 400 })
        expect(mocks.patchAgent).not.toHaveBeenCalled()
    })

    it('follows the box again by clearing all three fields', async () => {
        await setAgentModel(ctx, 'a1', { connectionId: null, model: null })
        expect(mocks.patchAgent).toHaveBeenCalledWith({ host: 'box' }, 'eng-1', { connectionId: null, provider: null, model: null })
    })

    it("offers Smart routing from the routes of the coworker's Box, before the workspace's", async () => {
        const route = { id: 'r1', name: 'Code', description: 'asks for code', examples: [], pick: { connectionId: 'claude', model: 'claude-opus-5-5' }, effort: null, template: null }
        const listWith = (workspace: unknown[], spaceRoutes: Record<string, unknown[]>) => mocks.listConnections.mockResolvedValue({ connections: [connection({})], default: null, backups: NO_BOX_BACKUPS, routes: { enabled: true, routes: workspace }, spaceRoutes })
        mocks.coworkerSpaceId.mockResolvedValue('marketing')
        listWith([], { marketing: [route] })
        expect((await readAgentModels(ctx, 'a1')).smartRouting?.available).toBe(true)
        expect(mocks.coworkerSpaceId).toHaveBeenCalledWith(7, 'eng-1')
        listWith([route], { marketing: [] })
        expect((await readAgentModels(ctx, 'a1')).smartRouting?.available).toBe(false)
    })

    it('reads and pins the Chief of Staff by its name', async () => {
        mocks.resolveRunTarget.mockResolvedValue({ conn: { host: 'box' }, engineAgentId: 'foreman' })
        await readAgentModels(ctx, 'foreman')
        expect(mocks.getAgent).toHaveBeenCalledWith({ host: 'box' }, 'foreman')
        await setAgentModel(ctx, 'foreman', { connectionId: 'claude', model: 'claude-opus-5-5' })
        expect(mocks.patchAgent).toHaveBeenCalledWith({ host: 'box' }, 'foreman', { connectionId: 'claude', provider: 'claude-code', model: 'claude-opus-5-5' })
    })
})

describe('Smart routing for every coworker', () => {
    const admin = { ...actor, role: 'admin' } as never
    const ROUTES = { enabled: true, routes: [{ id: 'r1', name: 'Code', description: 'asks for code', examples: [], pick: { connectionId: 'claude', model: 'claude-opus-5-5' }, effort: null, template: null }] }
    const detailOf = (smartRouting: boolean) => ({ config: { connectionId: 'claude', model: 'claude-opus-5-5', smartRouting } })

    beforeEach(() => {
        Object.values(mocks).forEach(mock => mock.mockReset())
        mocks.supportsModelRoutes.mockResolvedValue(true)
        mocks.listConnections.mockResolvedValue({ connections: [], default: null, backups: NO_BOX_BACKUPS, routes: ROUTES })
        mocks.selectMany.mockResolvedValue({
            data: [
                { id: 'a1', name: 'Ada', engine_agent_id: 'eng-1' },
                { id: 'a2', name: 'Bob', engine_agent_id: 'eng-2' },
                { id: 'a3', name: 'Cy', engine_agent_id: 'eng-3' },
                { id: 'a4', name: 'Dee', engine_agent_id: null },
            ],
        })
        mocks.getAgent.mockImplementation(async (_conn: unknown, id: string) => detailOf(id === 'eng-2'))
    })

    it('switches on only the field, keeping each model as its fallback, and counts those already on', async () => {
        mocks.patchAgent.mockImplementation(async (_conn: unknown, id: string) => {
            if (id === 'eng-3') throw new Error('engine down')
        })
        expect(await enableSmartRoutingForAllCoworkers(admin, 7)).toEqual({ switched: 1, alreadyOn: 1, failed: ['Cy'] })
        expect(mocks.selectMany).toHaveBeenCalledWith({}, 'agents', ['id', 'name', 'engine_agent_id'], { workspace_id: 7, kind: 'coworker' })
        expect(mocks.patchAgent.mock.calls.map(call => call[2])).toEqual([{ smartRouting: true }, { smartRouting: true }])
        expect(mocks.patchAgent).not.toHaveBeenCalledWith(expect.anything(), 'eng-2', expect.anything())
        expect(mocks.emitCoworkerChange).toHaveBeenCalledTimes(1)
    })

    it('leaves it to admins', async () => {
        await expect(enableSmartRoutingForAllCoworkers(actor as never, 7)).rejects.toMatchObject({ name: 'MissingPermissionError', permission: 'ai.routing' })
        expect(mocks.patchAgent).not.toHaveBeenCalled()
    })

    it('refuses an engine older than Smart routing', async () => {
        mocks.supportsModelRoutes.mockResolvedValue(false)
        await expect(enableSmartRoutingForAllCoworkers(admin, 7)).rejects.toMatchObject({ code: 'smartRoutingNeedsUpdate' })
    })

    it('refuses while the workspace switch is off or no route can be picked', async () => {
        mocks.listConnections.mockResolvedValue({ connections: [], default: null, backups: NO_BOX_BACKUPS, routes: { ...ROUTES, enabled: false } })
        await expect(enableSmartRoutingForAllCoworkers(admin, 7)).rejects.toMatchObject({ code: 'smartRoutingNoRoute' })
        mocks.listConnections.mockResolvedValue({ connections: [], default: null, backups: NO_BOX_BACKUPS, routes: { enabled: true, routes: [{ ...ROUTES.routes[0], description: ' ' }] } })
        await expect(enableSmartRoutingForAllCoworkers(admin, 7)).rejects.toMatchObject({ code: 'smartRoutingNoRoute' })
        expect(mocks.patchAgent).not.toHaveBeenCalled()
    })
})
