import type { ModelRoute, ReasoningEffort } from '@rerun/contracts'
import { workspaceActor } from '@/app/api/_auth/access'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createSchedule, deleteSchedule, getAgent, getSchedule, getTrigger, listConnections, listSchedules, listSkills, listTriggers, patchAgent, setBoxBackups, setBoxDefault, supportsAgentBackups, supportsAutomationEffort, supportsBoxRoutes, supportsModelRoutes, supportsScheduleRename, supportsScriptRoutines, supportsTaskRoutines, updateSchedule, updateTrigger, supportsLongScripts } from '@/lib/engine/client'
import type { BoxConnection, EngineAgentDetail } from '@/lib/engine/types'

import { renameAgent } from './agent.service'
import { setSpaceRoutes, setWorkspaceRoutes } from './model-routes.service'
import { resolveAgentTarget } from './chat.service'
import { dispatchAccountTool } from './mcp-account.service'
import { listInstalledServices } from './services.service'
import { getWorkspaceConnection } from './workspace-engine.service'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase } from '@/test/supabase-fake'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), agentRowIdOfAnyId: async (agentId: string) => agentId }))
vi.mock('@/lib/engine/client')
vi.mock('@/lib/triggers/webhook', () => ({ MAX_TRIGGER_BODY_BYTES: 1, triggerWebhookUrl: vi.fn(async () => 'https://hook') }))
vi.mock('./model-routes.service', () => ({ setWorkspaceRoutes: vi.fn(), setSpaceRoutes: vi.fn() }))
vi.mock('./chat.service', () => ({ ensureSessionRow: vi.fn(), resolveAgentTarget: vi.fn() }))
vi.mock('./workspace-engine.service', async () => ({ ...(await import('@/app/api/_services/no-engine-error')), getWorkspaceConnection: vi.fn() }))
vi.mock('./agent.service', () => ({ changeAgentHandle: vi.fn(), createAgent: vi.fn(), deleteAgent: vi.fn(), moveAgentToBox: vi.fn(), renameAgent: vi.fn() }))
vi.mock('./agent-setup.service', () => ({ installServiceSlugs: vi.fn() }))
vi.mock('./service-catalog.service', () => ({ listCatalogServices: vi.fn(), searchCatalogServices: vi.fn() }))
vi.mock('./services.service', () => ({ listInstalledServices: vi.fn(), uninstallService: vi.fn() }))
vi.mock('./mcp-knowledge.service', () => ({ dispatchKnowledgeTool: vi.fn() }))
vi.mock('@/lib/foreman/member-turn', () => ({ sendForemanTurnAsMember: vi.fn() }))
vi.mock('@/lib/foreman/box-tools', () => ({ dispatchBoxTool: vi.fn() }))

const WORKSPACE_ID = 7
const CONN = { baseUrl: 'http://engine', apiKey: null }

function connection(id: string, name: string, provider: BoxConnection['provider'], models: string[], connected = true): BoxConnection {
    return { id, name, provider, models, extraModels: [], createdAt: '2026-01-01T00:00:00.000Z', connected, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [] }
}

const CONNECTIONS = [connection('codex-clem', 'Codex Clem', 'codex', ['gpt-6-sol']), connection('claude-clem', 'Claude Clem', 'claude', ['claude-opus-5-5']), connection('claude-rerun', 'Rerun (person@example.com)', 'claude', ['claude-opus-5-5'])]

function detail(resolvedConnectionId: string, model: string | null, effort: ReasoningEffort | null = null): EngineAgentDetail {
    return { config: { model, provider: 'claude', effort }, resolvedConnectionId, resolvedProvider: 'claude', resolvedModel: 'claude-opus-5-5' } as EngineAgentDetail
}

function onCodex(effort: ReasoningEffort | null): EngineAgentDetail {
    return { config: { model: 'gpt-6-sol', provider: 'codex', effort }, resolvedConnectionId: 'codex-clem', resolvedProvider: 'codex', resolvedModel: 'gpt-6-sol' } as EngineAgentDetail
}

describe('dispatchAccountTool, what a coworker runs on', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'engine-agent' })
        vi.mocked(getWorkspaceConnection).mockResolvedValue(CONN)
        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: { connectionId: 'claude-rerun', model: 'claude-opus-5-5' }, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: false, routes: [] }, spaceRoutes: {} })
        vi.mocked(getAgent).mockResolvedValue(onCodex(null))
        withServiceRole(fakeSupabase(() => undefined))
    })

    it('lists the connections with the one that holds the default', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'list_ai_connections', {})).resolves.toEqual({
            default: { connectionId: 'claude-rerun', model: 'claude-opus-5-5', connectionName: 'Rerun (person@example.com)' },
            connections: [
                { id: 'codex-clem', name: 'Codex Clem', provider: 'codex', models: ['gpt-6-sol'], connected: true, isDefault: false },
                { id: 'claude-clem', name: 'Claude Clem', provider: 'claude', models: ['claude-opus-5-5'], connected: true, isDefault: false },
                { id: 'claude-rerun', name: 'Rerun (person@example.com)', provider: 'claude', models: ['claude-opus-5-5'], connected: true, isDefault: true },
            ],
            backups: { chain: [], creditLastResort: false },
            routing: { enabled: false, routes: [], boxes: [] },
        })
    })

    it('moves a coworker pinned to Codex onto the Claude account it names, and reports what it runs on', async () => {
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5'))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', connectionId: 'claude-rerun', model: 'claude-opus-5-5' })).resolves.toMatchObject({
            runsOn: { connectionId: 'claude-rerun', connectionName: 'Rerun (person@example.com)', provider: 'claude', model: 'claude-opus-5-5', effort: null, followsWorkspaceDefault: false },
        })

        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { connectionId: 'claude-rerun', provider: 'claude', model: 'claude-opus-5-5', effort: null })
    })

    it('keeps the saved effort across a change of model, brought down to what the new model takes', async () => {
        vi.mocked(getAgent).mockResolvedValue(onCodex('ultra'))
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5', 'max'))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', connectionId: 'claude-rerun', model: 'claude-opus-5-5' })).resolves.toMatchObject({ runsOn: { model: 'claude-opus-5-5', effort: 'max' } })

        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { connectionId: 'claude-rerun', provider: 'claude', model: 'claude-opus-5-5', effort: 'max' })
    })

    it('sets the model and its effort in one call', async () => {
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5', 'medium'))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', connectionId: 'claude-rerun', model: 'claude-opus-5-5', effort: 'medium' })).resolves.toMatchObject({ runsOn: { effort: 'medium' } })

        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { connectionId: 'claude-rerun', provider: 'claude', model: 'claude-opus-5-5', effort: 'medium' })
    })

    it('changes the effort alone of a coworker pinned to a model, and reports it', async () => {
        vi.mocked(getAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5', 'low'))
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5', 'high'))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', effort: 'high' })).resolves.toMatchObject({ runsOn: { connectionName: 'Rerun (person@example.com)', effort: 'high' } })

        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { effort: 'high' })
    })

    it('refuses an effort the model does not take, and writes nothing', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', name: 'Renamed', connectionId: 'claude-rerun', model: 'claude-opus-5-5', effort: 'ultra' })).rejects.toThrow(/does not take effort "ultra".*low, medium, high, xhigh, max/)

        expect(patchAgent).not.toHaveBeenCalled()
    })

    it('refuses an effort on a coworker that follows the workspace default', async () => {
        vi.mocked(getAgent).mockResolvedValue(detail('claude-rerun', null))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', effort: 'high' })).rejects.toThrow(/goes with a model of its own/)

        expect(patchAgent).not.toHaveBeenCalled()
    })

    it('reports the provider default for a coworker whose saved effort belongs to another model', async () => {
        const pinned = detail('claude-rerun', 'claude-opus-5-5', 'high')
        vi.mocked(getAgent).mockResolvedValue({ ...pinned, config: { ...pinned.config, setup: { required: null, completedAt: null, sessionId: null }, mcpServers: [] }, resolvedModel: 'claude-sonnet-5-5', soul: '', install: '' } as EngineAgentDetail)
        for (const list of [listSkills, listSchedules, listTriggers]) vi.mocked(list).mockResolvedValue([] as never)
        vi.mocked(getTrigger).mockResolvedValue({ slug: 'hook', messages: null } as never)
        vi.mocked(listInstalledServices).mockResolvedValue({ services: [] } as never)

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-own' })).resolves.toMatchObject({ runsOn: { model: 'claude-sonnet-5-5', effort: null } })
    })

    it('writes nothing when the provider alone could mean two accounts', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', name: 'Renamed', provider: 'claude', model: 'claude-opus-5-5' })).rejects.toThrow(/several claude connections/)

        expect(patchAgent).not.toHaveBeenCalled()
    })

    it('puts a coworker back on the workspace default by clearing its whole pin', async () => {
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', null))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', model: null })).resolves.toMatchObject({ runsOn: { followsWorkspaceDefault: true } })

        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { connectionId: null, provider: null, model: null })
    })

    it('reads the connection in use only for a model named alone', async () => {
        vi.mocked(getAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5'))
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', 'claude-opus-5-5'))

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', model: 'claude-opus-5-5' })

        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ connectionId: 'claude-rerun' }))
    })

    it('leaves the pin out of a patch that names none of it', async () => {
        vi.mocked(patchAgent).mockResolvedValue(detail('claude-rerun', null))

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', verbosity: 'concise' })

        expect(listConnections).not.toHaveBeenCalled()
        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { verbosity: 'concise' })
    })

    it('sets the workspace default on a pair the workspace really holds', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'set_default_model', { connectionId: 'claude-clem', model: 'claude-opus-5-5' })).resolves.toEqual({
            default: { connectionId: 'claude-clem', connectionName: 'Claude Clem', provider: 'claude', model: 'claude-opus-5-5' },
        })

        expect(setBoxDefault).toHaveBeenCalledWith(CONN, { connectionId: 'claude-clem', model: 'claude-opus-5-5' })
    })

    it('refuses a default the connection cannot serve', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'set_default_model', { connectionId: 'codex-clem', model: 'claude-opus-5-5' })).rejects.toThrow(/does not serve/)

        expect(setBoxDefault).not.toHaveBeenCalled()
    })

    it('gives a scheduled task a model of its own, and takes it back on null', async () => {
        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', name: 'Daily', body: 'Go', cron: '0 9 * * *', connectionId: 'claude-rerun', model: 'claude-opus-5-5' })
        expect(createSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ connectionId: 'claude-rerun', provider: 'claude', model: 'claude-opus-5-5' }))

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', model: null })
        expect(updateSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', 'daily', expect.objectContaining({ connectionId: null, provider: null, model: null }))
    })

    it('gives a scheduled task its model and its effort in one call', async () => {
        vi.mocked(supportsAutomationEffort).mockResolvedValue(true)

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', name: 'Daily', body: 'Go', cron: '0 9 * * *', connectionId: 'claude-rerun', model: 'claude-opus-5-5', effort: 'high' })

        expect(createSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ model: 'claude-opus-5-5', effort: 'high' }))
    })

    it('checks the effort of a scheduled task that follows its coworker against the coworker\'s model', async () => {
        vi.mocked(supportsAutomationEffort).mockResolvedValue(true)
        vi.mocked(getSchedule).mockResolvedValue({ slug: 'daily', provider: null, model: null } as never)

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', effort: 'ultra' })
        expect(updateSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', 'daily', expect.objectContaining({ effort: 'ultra' }))

        vi.mocked(getAgent).mockResolvedValue(detail('claude-rerun', null))
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', effort: 'ultra' })).rejects.toThrow(/claude-opus-5-5 does not take effort "ultra"/)
    })

    it('refuses an effort on a scheduled script, and writes nothing', async () => {
        vi.mocked(supportsAutomationEffort).mockResolvedValue(true)
        vi.mocked(getSchedule).mockResolvedValueOnce({ slug: 'nightly', kind: 'script', provider: null, model: null } as never)

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'nightly', effort: 'high' })).rejects.toThrow(/nightly is a script, which runs no model/)

        expect(updateSchedule).not.toHaveBeenCalled()
    })

    it("renames a coworker's scheduled task in place, keeping its slug (RER-1408)", async () => {
        vi.mocked(supportsScheduleRename).mockResolvedValueOnce(true)

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', name: 'Morning sourcing' })

        expect(updateSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', 'daily', expect.objectContaining({ name: 'Morning sourcing' }))
        expect(createSchedule).not.toHaveBeenCalled()
        expect(deleteSchedule).not.toHaveBeenCalled()
    })

    it('refuses a rename on an engine that would drop the name, and writes nothing', async () => {
        vi.mocked(supportsScheduleRename).mockResolvedValueOnce(false)

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', name: 'Morning sourcing' })).rejects.toThrow(/too old to rename a routine/)

        expect(updateSchedule).not.toHaveBeenCalled()
    })

    it('leaves the effort of a scheduled task alone when the call names none', async () => {
        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', connectionId: 'codex-clem', model: 'gpt-6-sol' })

        expect(updateSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', 'daily', expect.not.objectContaining({ effort: expect.anything() }))
        expect(supportsAutomationEffort).not.toHaveBeenCalled()
    })

    it('refuses an effort on an engine that would drop it, and writes nothing', async () => {
        vi.mocked(supportsAutomationEffort).mockResolvedValue(false)

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_trigger', { agentId: 'agent-own', slug: 'hook', effort: 'medium' })).rejects.toThrow(/too old to keep an effort/)

        expect(updateTrigger).not.toHaveBeenCalled()
    })

    it('gives a trigger an effort the model it pins takes', async () => {
        vi.mocked(supportsAutomationEffort).mockResolvedValue(true)
        vi.mocked(updateTrigger).mockResolvedValue({ slug: 'hook', token: 't', effort: 'max' } as never)

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_trigger', { agentId: 'agent-own', slug: 'hook', connectionId: 'claude-rerun', model: 'claude-opus-5-5', effort: 'ultra' })).rejects.toThrow(/does not take effort "ultra"/)
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_trigger', { agentId: 'agent-own', slug: 'hook', connectionId: 'claude-rerun', model: 'claude-opus-5-5', effort: 'max' })).resolves.toMatchObject({ effort: 'max' })

        expect(updateTrigger).toHaveBeenCalledTimes(1)
        expect(updateTrigger).toHaveBeenCalledWith(CONN, 'engine-agent', 'hook', expect.objectContaining({ model: 'claude-opus-5-5', effort: 'max' }))
    })

    it('gives a trigger a model of its own', async () => {
        vi.mocked(updateTrigger).mockResolvedValue({ slug: 'hook', token: 't' } as never)

        await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'upsert_trigger', { agentId: 'agent-own', slug: 'hook', connectionId: 'codex-clem', model: 'gpt-6-sol' })

        expect(updateTrigger).toHaveBeenCalledWith(CONN, 'engine-agent', 'hook', expect.objectContaining({ connectionId: 'codex-clem', provider: 'codex', model: 'gpt-6-sol' }))
    })
})

describe('dispatchAccountTool, backup models', () => {
    const WORKSPACE_CHAIN = { backups: [{ connectionId: 'codex-clem', model: 'gpt-6-sol' }], rerunCreditLastResort: true }
    const OWN = [{ connectionId: 'claude-clem', model: 'claude-opus-5-5' }]
    const withBackups = (backups: EngineAgentDetail['config']['backups']) =>
        ({ ...onCodex(null), soul: '', install: '', config: { ...onCodex(null).config, name: 'dev', description: '', setup: { required: null, completedAt: null }, mcpServers: [], tools: {}, selfImprovement: {}, backups } }) as unknown as EngineAgentDetail

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'engine-agent' })
        vi.mocked(getWorkspaceConnection).mockResolvedValue(CONN)
        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: null, backups: WORKSPACE_CHAIN, routes: { enabled: false, routes: [] }, spaceRoutes: {} })
        vi.mocked(supportsAgentBackups).mockResolvedValue(true)
        vi.mocked(listSkills).mockResolvedValue([])
        vi.mocked(listSchedules).mockResolvedValue([])
        vi.mocked(listTriggers).mockResolvedValue([])
        vi.mocked(listInstalledServices).mockResolvedValue({ services: [] } as never)
    })

    it("reads the chain a coworker follows, its own or the workspace's", async () => {
        vi.mocked(getAgent).mockResolvedValue(withBackups(null))
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-own' })).resolves.toMatchObject({
            backups: { followsWorkspace: true, chain: [{ connectionId: 'codex-clem', connectionName: 'Codex Clem', model: 'gpt-6-sol' }], creditLastResort: true },
        })

        vi.mocked(getAgent).mockResolvedValue(withBackups(OWN))
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-own' })).resolves.toMatchObject({
            backups: { followsWorkspace: false, chain: [{ connectionId: 'claude-clem', connectionName: 'Claude Clem', model: 'claude-opus-5-5' }] },
        })
    })

    it('gives a coworker its own chain, and reports the chain it now follows', async () => {
        vi.mocked(patchAgent).mockResolvedValue(withBackups(OWN))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', backups: OWN })).resolves.toMatchObject({
            updated: ['backups'],
            backups: { followsWorkspace: false, chain: [{ connectionId: 'claude-clem', model: 'claude-opus-5-5' }], creditLastResort: true },
        })
        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { backups: OWN })
    })

    it('puts a coworker back on the workspace chain with null', async () => {
        vi.mocked(patchAgent).mockResolvedValue(withBackups(null))

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', backups: null })).resolves.toMatchObject({ backups: { followsWorkspace: true } })
        expect(patchAgent).toHaveBeenCalledWith(CONN, 'engine-agent', { backups: null })
    })

    it('refuses a chain on an engine that would drop it, and a chain that is not a list of pairs, writing nothing', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', backups: 'gpt-6-sol' })).rejects.toThrow(/connectionId, model/)
        vi.mocked(supportsAgentBackups).mockResolvedValue(false)
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', backups: OWN })).rejects.toThrow(/too old/)
        expect(patchAgent).not.toHaveBeenCalled()
    })

    it('refuses an unknown connection, a model it does not serve, the Rerun one and a pair listed twice, before renaming anything', async () => {
        const call = (backups: unknown) => dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'update_agent', { agentId: 'agent-own', name: 'Dev', backups })
        await expect(call([{ connectionId: 'nope', model: 'gpt-6-sol' }])).rejects.toThrow(/Unknown AI connection "nope"/)
        await expect(call([{ connectionId: 'codex-clem', model: 'claude-opus-5-5' }])).rejects.toThrow(/does not serve "claude-opus-5-5"/)
        await expect(call([{ connectionId: 'rerun', model: 'rerun' }])).rejects.toThrow(/never a backup/)
        await expect(call([...OWN, ...OWN])).rejects.toThrow(/listed twice/)
        expect(renameAgent).not.toHaveBeenCalled()
        expect(patchAgent).not.toHaveBeenCalled()
    })

    it('sets the workspace chain and keeps the Rerun credit switch the call leaves out', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'set_backup_models', { backups: OWN })).resolves.toHaveProperty('backups')
        expect(setBoxBackups).toHaveBeenCalledWith(CONN, { backups: OWN, rerunCreditLastResort: true })
    })

    it('leaves the workspace chain to admins', async () => {
        const member = { kind: 'user', userId: 'u', workspaceId: WORKSPACE_ID, role: 'member', boxScope: null, organizationStaff: false } as never
        await expect(dispatchAccountTool(member, 'set_backup_models', { backups: OWN })).rejects.toThrow()
        expect(setBoxBackups).not.toHaveBeenCalled()
    })

    it('puts every coworker on Smart routing for an admin only, once the workspace has a route', async () => {
        const member = { kind: 'user', userId: 'u', workspaceId: WORKSPACE_ID, role: 'member', boxScope: null, organizationStaff: false } as never
        await expect(dispatchAccountTool(member, 'enable_smart_routing_for_all', {})).rejects.toThrow(/Only an admin/)
        vi.mocked(supportsModelRoutes).mockResolvedValue(true)
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'enable_smart_routing_for_all', {})).rejects.toThrow(/add a route first/)
        expect(patchAgent).not.toHaveBeenCalled()
    })
})

describe('dispatchAccountTool, the routes of Smart routing', () => {
    const CODE: ModelRoute = { id: 'route-code', name: 'Code', description: 'asks for code', examples: [], pick: { connectionId: 'codex-clem', model: 'gpt-6-sol' }, effort: 'high', template: 'code' }
    const member = { kind: 'user', userId: 'u', workspaceId: WORKSPACE_ID, role: 'member', boxScope: null, organizationStaff: false } as never
    const setRoutes = (args: Record<string, unknown>) => dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'set_model_routes', args)
    const written = () => vi.mocked(setWorkspaceRoutes).mock.calls[0]?.[1]

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(getWorkspaceConnection).mockResolvedValue(CONN)
        vi.mocked(supportsModelRoutes).mockResolvedValue(true)
        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [CODE] }, spaceRoutes: {} })
    })

    it('lists the routes with the name of their connection', async () => {
        await expect(dispatchAccountTool(member, 'list_ai_connections', {})).resolves.toMatchObject({
            routing: { enabled: true, routes: [{ id: 'route-code', name: 'Code', description: 'asks for code', examples: [], connectionId: 'codex-clem', connectionName: 'Codex Clem', model: 'gpt-6-sol', effort: 'high' }] },
        })
    })

    it('adds a route without an id, keeps the id, template and effort of the one it changes, and the switch it leaves out', async () => {
        await expect(
            setRoutes({
                routes: [
                    { id: 'route-code', name: 'Code', description: 'asks to write or fix code', connectionId: 'codex-clem', model: 'gpt-6-sol' },
                    { name: 'Quick answers', description: 'asks a short question', examples: ['what time is it in Tokyo?'], connectionId: 'claude-clem', model: 'claude-opus-5-5' },
                    { name: 'Anything else', description: 'is about anything else', connectionId: null, model: null },
                ],
            }),
        ).resolves.toHaveProperty('routing')
        const next = written()
        expect(next?.enabled).toBe(true)
        expect(next?.routes[0]).toEqual({ ...CODE, description: 'asks to write or fix code' })
        expect(next?.routes[1]).toMatchObject({ name: 'Quick answers', examples: ['what time is it in Tokyo?'], pick: { connectionId: 'claude-clem', model: 'claude-opus-5-5' }, template: null })
        expect(next?.routes[1]?.id).toMatch(/^[0-9a-f-]{36}$/)
        expect(next?.routes[2]).toMatchObject({ pick: null, effort: null })
    })

    it('deletes the routes left out only once confirmed, and switches Smart routing off when asked', async () => {
        await expect(setRoutes({ routes: [] })).rejects.toThrow(/deletes the route "Code".*confirm: true/)
        expect(setWorkspaceRoutes).not.toHaveBeenCalled()
        await setRoutes({ routes: [], enabled: false, confirm: true })
        expect(written()).toEqual({ enabled: false, routes: [] })
    })

    it('keeps a saved pick whose connection signed out, and refuses a new one on it', async () => {
        const signedOut = [connection('codex-clem', 'Codex Clem', 'codex', ['gpt-6-sol'], false), ...CONNECTIONS.slice(1)]
        vi.mocked(listConnections).mockResolvedValue({ connections: signedOut, default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [CODE] }, spaceRoutes: {} })
        await setRoutes({ routes: [{ id: 'route-code', name: 'Code', description: 'asks for code', connectionId: 'codex-clem', model: 'gpt-6-sol' }] })
        expect(written()?.routes[0]?.pick).toEqual(CODE.pick)
        await expect(setRoutes({ routes: [{ name: 'Codex', description: 'asks for codex', connectionId: 'codex-clem', model: 'gpt-6-sol' }] })).rejects.toThrow(/not signed in/)
    })

    it('keeps the level of a route on the fallback model, takes any level for it, and clears it on null', async () => {
        const fallback: ModelRoute = { ...CODE, pick: null, effort: 'high' }
        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [fallback] }, spaceRoutes: {} })
        const again = (extra: Record<string, unknown>) => setRoutes({ routes: [{ id: 'route-code', name: 'Code', description: 'asks for code', ...extra }] })
        await again({})
        expect(written()?.routes[0]).toMatchObject({ pick: null, effort: 'high' })
        vi.mocked(setWorkspaceRoutes).mockClear()
        await again({ effort: 'ultra' })
        expect(written()?.routes[0]?.effort).toBe('ultra')
        vi.mocked(setWorkspaceRoutes).mockClear()
        await again({ effort: null })
        expect(written()?.routes[0]?.effort).toBeNull()
    })

    it('keeps the examples of a saved route left out, and clears them on []', async () => {
        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [{ ...CODE, examples: ['fix this bug'] }] }, spaceRoutes: {} })
        const again = (extra: Record<string, unknown>) => setRoutes({ routes: [{ id: 'route-code', name: 'Code', description: 'asks for code', connectionId: 'codex-clem', model: 'gpt-6-sol', ...extra }] })
        await again({})
        expect(written()?.routes[0]?.examples).toEqual(['fix this bug'])
        vi.mocked(setWorkspaceRoutes).mockClear()
        await again({ examples: [] })
        expect(written()?.routes[0]?.examples).toEqual([])
    })

    it('refuses a model the connection does not serve, an unknown id, an id passed twice, two routes of one name, a level the model does not take, and too many routes, writing nothing', async () => {
        await expect(setRoutes({ routes: [{ name: 'Code', description: 'x', connectionId: 'codex-clem', model: 'claude-opus-5-5' }] })).rejects.toThrow(/does not serve "claude-opus-5-5"/)
        await expect(setRoutes({ routes: [{ id: 'nope', name: 'Code', description: 'x' }] })).rejects.toThrow(/no route has the id "nope"/)
        await expect(setRoutes({ routes: [{ id: 'route-code', name: 'Code', description: 'x' }, { id: 'route-code', name: 'Code bis', description: 'y' }] })).rejects.toThrow(/routes\.1: the id "route-code" is passed twice/)
        await expect(setRoutes({ routes: [{ name: 'Code', description: 'x' }, { name: 'code', description: 'y' }] })).rejects.toThrow(/Two routes are named "code"/)
        await expect(setRoutes({ routes: [{ name: 'Code', description: 'x', connectionId: 'claude-clem', model: 'claude-opus-5-5', effort: 'ultra' }] })).rejects.toThrow(/does not take effort "ultra"/)
        await expect(setRoutes({ routes: Array.from({ length: 7 }, (_, index) => ({ name: `R${index}`, description: 'x' })) })).rejects.toThrow(/up to 6 routes/)
        await expect(setRoutes({ routes: [{ name: 'x'.repeat(61), description: 'x' }] })).rejects.toThrow(/routes\.0 name/)
        expect(setWorkspaceRoutes).not.toHaveBeenCalled()
    })

    it("writes the routes of a Box named by its name, starting from the workspace's, and lists them", async () => {
        withServiceRole(fakeSupabase(table => (table === 'spaces' ? { data: [{ id: 'box-marketing', name: 'Marketing' }] } : undefined)))
        vi.mocked(supportsBoxRoutes).mockResolvedValue(true)
        await setRoutes({ box: 'marketing', routes: [{ id: 'route-code', name: 'Code', description: 'asks for code', connectionId: 'codex-clem', model: 'gpt-6-sol' }] })
        expect(setSpaceRoutes).toHaveBeenCalledWith(WORKSPACE_ID, 'box-marketing', [expect.objectContaining({ id: 'route-code', name: 'Code' })])
        expect(setWorkspaceRoutes).not.toHaveBeenCalled()

        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [CODE] }, spaceRoutes: { 'box-marketing': [CODE] } })
        await expect(dispatchAccountTool(member, 'list_ai_connections', {})).resolves.toMatchObject({ routing: { boxes: [{ boxId: 'box-marketing', boxName: 'Marketing', routes: [{ id: 'route-code', connectionName: 'Codex Clem' }] }] } })
    })

    it('asks before sending a Box with routes of its own back to the workspace, and refuses a Box it does not know', async () => {
        withServiceRole(fakeSupabase(table => (table === 'spaces' ? { data: [{ id: 'box-marketing', name: 'Marketing' }] } : undefined)))
        vi.mocked(supportsBoxRoutes).mockResolvedValue(true)
        vi.mocked(listConnections).mockResolvedValue({ connections: CONNECTIONS, default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [CODE] }, spaceRoutes: { 'box-marketing': [CODE] } })
        await expect(setRoutes({ box: 'Marketing', routes: null })).rejects.toThrow(/confirm: true/)
        await expect(setRoutes({ box: 'Sales', routes: [CODE] })).rejects.toThrow(/No Box is named "Sales"/)
        expect(setSpaceRoutes).not.toHaveBeenCalled()
        await setRoutes({ box: 'box-marketing', routes: null, confirm: true })
        expect(setSpaceRoutes).toHaveBeenCalledWith(WORKSPACE_ID, 'box-marketing', null)
    })

    it('asks for the id when two Boxes share the name it was given', async () => {
        withServiceRole(fakeSupabase(table => (table === 'spaces' ? { data: [{ id: 'box-a', name: 'Marketing' }, { id: 'box-b', name: 'marketing' }] } : undefined)))
        vi.mocked(supportsBoxRoutes).mockResolvedValue(true)
        await expect(setRoutes({ box: 'Marketing', routes: [CODE] })).rejects.toThrow(/2 Boxes are named "Marketing": pass the id of one, "box-a" or "box-b"/)
        expect(setSpaceRoutes).not.toHaveBeenCalled()
        await setRoutes({ box: 'box-b', routes: [CODE] })
        expect(setSpaceRoutes).toHaveBeenCalledWith(WORKSPACE_ID, 'box-b', [expect.objectContaining({ id: 'route-code' })])
    })

    it('leaves the routes to admins, on an engine that keeps them', async () => {
        await expect(dispatchAccountTool(member, 'set_model_routes', { routes: [CODE] })).rejects.toThrow(/Only an admin/)
        vi.mocked(supportsModelRoutes).mockResolvedValue(false)
        await expect(setRoutes({ routes: [CODE] })).rejects.toThrow(/next update/)
        expect(setWorkspaceRoutes).not.toHaveBeenCalled()
    })
})

describe('dispatchAccountTool, a scheduled script', () => {
    const actor = workspaceActor(WORKSPACE_ID)
    const script = { runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures' as const }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'engine-agent' })
        vi.mocked(supportsScriptRoutines).mockResolvedValue(true)
    })

    it('creates a script on the coworker, with no model', async () => {
        await dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'Sync prices', body: 'python3 sync.py', cron: '0 */6 * * *', script: { timeoutMinutes: 15 } })
        expect(createSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ body: 'python3 sync.py', kind: 'script', script: { ...script, timeoutSec: 900 } }))
        expect(listConnections).not.toHaveBeenCalled()
    })

    it('passes a computer named by its handle for the engine to resolve', async () => {
        await dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'Nas backup', body: 'python3 backup.py', cron: '0 2 * * *', script: { runsOn: '#synology', notifyOnSuccess: true } })
        expect(createSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ script: { runsOn: '#synology', folder: '', timeoutSec: 300, notify: 'always' } }))
    })

    it('takes more than an hour, or no limit, only where the machine can keep it', async () => {
        const endless = { agentId: 'agent-own', name: 'Bot', body: 'python3 bot.py', cron: '0 * * * *', script: { timeoutMinutes: 0 } }
        vi.mocked(supportsLongScripts).mockResolvedValue(false)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', endless)).rejects.toThrow(/1 h at most/)
        expect(createSchedule).not.toHaveBeenCalled()
        vi.mocked(supportsLongScripts).mockResolvedValue(true)
        await dispatchAccountTool(actor, 'upsert_schedule', endless)
        expect(createSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ script: { ...script, timeoutSec: 0 } }))
    })

    it('changes a script and keeps what the call leaves out', async () => {
        vi.mocked(getSchedule).mockResolvedValue({ kind: 'script', script: { ...script, folder: 'shared/scripts', notify: 'always' } } as never)
        await dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', slug: 'sync-prices', body: 'python3 sync.py --all', script: { timeoutMinutes: 60 } })
        expect(updateSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', 'sync-prices', expect.objectContaining({ body: 'python3 sync.py --all', script: { runsOn: null, folder: 'shared/scripts', timeoutSec: 3600, notify: 'always' } }))
    })

    it('refuses a model, a limit it does not offer, an instruction turned into a script and an engine too old', async () => {
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'X', body: 'x', cron: '0 2 * * *', model: 'claude-opus-5-5', script: {} })).rejects.toThrow(/A script runs no model/)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'X', body: 'x', cron: '0 2 * * *', effort: 'high', script: {} })).rejects.toThrow(/leave model, connectionId and effort out/)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'X', body: 'x', cron: '0 2 * * *', script: { timeoutMinutes: 7 } })).rejects.toThrow(/timeoutMinutes must be one of 1, 5, 15, 60/)
        vi.mocked(getSchedule).mockResolvedValue({ kind: 'instruction', script: null } as never)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', script: {} })).rejects.toThrow(/daily is an instruction/)
        vi.mocked(supportsScriptRoutines).mockResolvedValue(false)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'X', body: 'x', cron: '0 2 * * *', script: {} })).rejects.toThrow(/engine too old/)
        expect(createSchedule).not.toHaveBeenCalled()
        expect(updateSchedule).not.toHaveBeenCalled()
    })

    it('runs a shown task with its values, and keeps them when the update leaves them out', async () => {
        vi.mocked(supportsTaskRoutines).mockResolvedValue(true)
        await dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'Weekly entry', cron: '0 9 * * 1', task: { slug: 'create', values: [{ field: 'Name', value: 'Sam' }] } })
        const saved = { ...script, task: { slug: 'create', values: { Name: 'Sam' } } }
        expect(createSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', expect.objectContaining({ body: '', kind: 'script', script: saved }))
        vi.mocked(getSchedule).mockResolvedValue({ kind: 'script', script: saved } as never)
        await dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', slug: 'weekly-entry', task: { slug: 'create', notifyOnSuccess: true } })
        expect(updateSchedule).toHaveBeenCalledWith(CONN, 'engine-agent', 'weekly-entry', expect.objectContaining({ script: { ...saved, notify: 'always' } }))
    })

    it('never mixes a shown task with a command, an instruction or a model', async () => {
        vi.mocked(supportsTaskRoutines).mockResolvedValue(true)
        const task = { slug: 'create' }
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'X', cron: '0 2 * * *', task, script: {} })).rejects.toThrow(/no command and no model/)
        vi.mocked(getSchedule).mockResolvedValue({ kind: 'script', script: { ...script, task: { slug: 'create', values: {} } } } as never)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', slug: 'weekly-entry', script: {} })).rejects.toThrow(/runs a shown task/)
        vi.mocked(getSchedule).mockResolvedValue({ kind: 'instruction', script: null } as never)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', slug: 'daily', task })).rejects.toThrow(/does not run a shown task/)
        vi.mocked(supportsTaskRoutines).mockResolvedValue(false)
        await expect(dispatchAccountTool(actor, 'upsert_schedule', { agentId: 'agent-own', name: 'X', cron: '0 2 * * *', task })).rejects.toThrow(/engine too old/)
        expect(createSchedule).not.toHaveBeenCalled()
        expect(updateSchedule).not.toHaveBeenCalled()
    })
})
