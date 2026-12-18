import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor } from '@/app/api/_auth/access'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({
    resolveAgentTarget: vi.fn(),
    resolveRunTarget: vi.fn(),
    assertAgentInWorkspace: vi.fn(),
    assertSessionInWorkspace: vi.fn(),
    requireLightSessionActor: vi.fn(),
    visibleAgentIds: vi.fn(),
    moveAgentToBox: vi.fn(),
    duplicateAgent: vi.fn(),
    renameAgent: vi.fn(),
    deleteAgent: vi.fn(),
    getWorkspaceConnection: vi.fn(),
    requireWorkspaceContext: vi.fn(),
    engineSessionOf: vi.fn(),
    saveSecretsToVault: vi.fn(),
}))

const { AppError } = await vi.importActual<typeof import('@/lib/i18n/action-error')>('@/lib/i18n/action-error')
class AccessDeniedError extends AppError {}

vi.mock('@/app/api/_auth/access', () => ({
    AccessDeniedError,
    actorFromContext: (ctx: { userId: string; role: string; workspace: { id: number } }) => ({ kind: 'user', userId: ctx.userId, workspaceId: ctx.workspace.id, role: ctx.role, boxScope: 'all' }),
    assertAgentInWorkspace: mocks.assertAgentInWorkspace,
    assertSessionInWorkspace: mocks.assertSessionInWorkspace,
    requireLightSessionActor: mocks.requireLightSessionActor,
    visibleAgentIds: mocks.visibleAgentIds,
    keepVisible: <T,>(rows: T[], visible: 'all' | Set<string>, idOf: (row: T) => string) => (visible === 'all' ? rows : rows.filter(row => visible.has(idOf(row)))),
}))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceId: vi.fn(), requireWorkspaceContext: mocks.requireWorkspaceContext }))
vi.mock('@/lib/foreman/conversation', () => ({ engineSessionOf: mocks.engineSessionOf }))
vi.mock('@/app/api/_services/vault-install.service', () => ({ saveSecretsToVault: mocks.saveSecretsToVault }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget, resolveRunTarget: mocks.resolveRunTarget, sessionRowOf: vi.fn() }))
vi.mock('@/app/api/_services/agent.service', () => ({ moveAgentToBox: mocks.moveAgentToBox, duplicateAgent: mocks.duplicateAgent, renameAgent: mocks.renameAgent, deleteAgent: mocks.deleteAgent }))
vi.mock('@/app/api/_services/agent-activation.service', () => ({ activateAgent: vi.fn(), deactivateAgent: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: mocks.getWorkspaceConnection }))
vi.mock('@/app/api/_services/notification-audience.service', () => ({ followCoworker: vi.fn() }))
vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/ai/parse-schedule', () => ({ parseSchedule: vi.fn() }))
vi.mock('@/lib/services/registry', () => ({ connectorMcpServerNames: () => new Set(), connectorSkillOwners: () => new Map(), connectorSkillSlugs: vi.fn(), readRegistry: vi.fn(), registryFootprint: (entry: { mcpServers: string[]; envKeys: string[]; skills: string[] }) => entry }))
vi.mock('@/lib/chat/engine-history', () => ({ transformEngineMessages: (messages: unknown[]) => messages }))
vi.mock('@/lib/engine/client', () => ({
    supportsForemanCoworker: vi.fn(async () => false),
    createSkill: vi.fn(async () => ({ slug: 'skill' })),
    deleteSchedule: vi.fn(),
    listSkills: vi.fn(async () => []),
    runScheduleNow: vi.fn(async () => ({ runId: 'run-1', sessionId: 'es-1' })),
    patchAgent: vi.fn(),
    updateAgentKeys: vi.fn(),
    getAgentKeys: vi.fn(async () => ({ keys: ['OBLIO_CIF', 'NOTION_TOKEN'], engineKeys: ['RERUN_HUB_TOKEN'] })),
    getSessionMessages: vi.fn(),
    listSchedules: vi.fn(async () => [{ slug: 'daily', name: 'Daily', cron: '0 9 * * *', runAt: null, timezone: 'UTC', enabled: true, lastRunAt: null }]),
    listRuns: vi.fn(async () => []),
    getRun: vi.fn(),
    getAgent: vi.fn(async () => null),
    getSkill: vi.fn(async () => ({ slug: 'outreach', name: 'Outreach', description: 'd', body: 'Real procedure', files: [] })),
    updateSkill: vi.fn(async () => ({ slug: 'outreach' })),
    fetchSkillArchive: vi.fn(async () => new Uint8Array([1, 2, 3]).buffer),
    supportsScheduleRename: vi.fn(async () => true),
    supportsScriptRoutines: vi.fn(async () => true),
    supportsScheduleWeeks: vi.fn(async () => true),
    supportsBrowserAllowedSites: vi.fn(async () => true),
    supportsBrowserKeepConsentBanners: vi.fn(async () => true),
    supportsBrowserFreshSession: vi.fn(async () => true),
    supportsAgentBackups: vi.fn(async () => true),
    supportsAgentCompaction: vi.fn(async () => true),
    createSchedule: vi.fn(async () => ({ slug: 'sync', kind: 'script' })),
    updateSchedule: vi.fn(async () => ({ slug: 'sync', name: 'Sync', kind: 'script' })),
}))

const engine = await import('@/lib/engine/client')
const actions = await import('./agent.actions')
const routineActions = await import('./agent-routines.actions')
const skillActions = await import('./agent-skills.actions')
const browserSites = await import('./browser-sites.actions')
const agentBackups = await import('./agent-backups.actions')
const compaction = await import('./agent-compaction.actions')

const conn = { baseUrl: 'https://engine.test', apiKey: 'key' }
const MEMBER: Actor = { kind: 'user', userId: 'user-2', workspaceId: 7, role: 'member', boxScope: 'all' }
const AGENT = 'agent-1'

beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'engine-1' })
    mocks.resolveRunTarget.mockResolvedValue({ conn, engineAgentId: 'engine-1' })
    mocks.requireLightSessionActor.mockResolvedValue(MEMBER)
})

describe('the level each action asks of the Box', () => {
    it('takes manage to change what the coworker is', async () => {
        await skillActions.createSkillAction(AGENT, { name: 'Brief', description: 'd', body: 'b' })
        await routineActions.deleteScheduleAction(AGENT, 'daily')
        await actions.updateAgentKeysAction(AGENT, { set: { API_KEY: 'x' } })
        await actions.updateAgentConfigAction(AGENT, { verbosity: 'brief' } as never)
        await actions.updateAgentConfigAction(AGENT, { model: 'm-1' } as never)
        await actions.renameAgentAction(AGENT, 'Scout')
        await actions.deleteAgentAction(AGENT)

        expect(mocks.resolveAgentTarget.mock.calls).toEqual([
            [AGENT, 'manage'],
            [AGENT, 'manage'],
            [AGENT, 'manage'],
            [AGENT, 'manage'],
        ])
        expect(mocks.resolveRunTarget).toHaveBeenCalledWith(AGENT, 'manage')
        expect(mocks.assertAgentInWorkspace.mock.calls).toEqual([
            [AGENT, 'manage'],
            [AGENT, 'manage'],
        ])
    })

    it('takes manage to read its keys, to delete table rows and to switch its automations on', async () => {
        await actions.getAgentKeysAction(AGENT)
        await actions.deleteAgentTableRowsAction(AGENT, 'leads', [1])
        await actions.activateAgentAutomationsAction(AGENT)

        expect(mocks.resolveAgentTarget.mock.calls).toEqual([
            [AGENT, 'manage'],
            [AGENT, 'manage'],
            [AGENT, 'manage'],
        ])
    })

    it('takes use to read it, to list its routines and its variables and to run one now', async () => {
        await skillActions.listSkillsAction(AGENT)
        await routineActions.listAgentRoutinesAction(AGENT)
        await routineActions.testScheduleAction(AGENT, 'daily')
        await actions.listAgentVariablesAction(AGENT)

        expect(mocks.resolveAgentTarget.mock.calls).toEqual([[AGENT], [AGENT], [AGENT], [AGENT]])
    })

    it('lists the keys of the coworker with what reads them, never the engine keys', async () => {
        vi.mocked(engine.getAgent).mockResolvedValueOnce({ config: { mcpServers: [{ name: 'notion', args: [], env: { NOTION_TOKEN: '${NOTION_TOKEN}' }, headers: {} }] } } as never)
        const { readRegistry } = await import('@/lib/services/registry')
        vi.mocked(readRegistry).mockResolvedValueOnce({ services: {} })

        await expect(actions.listAgentVariablesAction(AGENT)).resolves.toEqual([
            { name: 'NOTION_TOKEN', usedBy: ['notion'], app: null },
            { name: 'OBLIO_CIF', usedBy: [], app: null },
        ])
    })

    it('says the variables could not be read, rather than that there are none', async () => {
        mocks.resolveAgentTarget.mockRejectedValue(new Error('engine unreachable'))

        await expect(actions.listAgentVariablesAction(AGENT)).resolves.toBeNull()
    })

    it('reports a member who only uses the Box, without reaching the engine', async () => {
        mocks.resolveAgentTarget.mockRejectedValue(new AccessDeniedError('boxManagerOnly'))

        await expect(skillActions.createSkillAction(AGENT, { name: 'Brief', description: 'd', body: 'b' })).resolves.toEqual({ success: false, error: 'Only an admin or a manager of this Box can do this', code: 'boxManagerOnly' })
        expect(engine.createSkill).not.toHaveBeenCalled()
    })

    it('says a coworker\'s routines could not be read, rather than that it has none', async () => {
        mocks.resolveAgentTarget.mockRejectedValue(new Error('engine unreachable'))

        await expect(routineActions.listAgentRoutinesAction(AGENT)).resolves.toBeNull()
    })

    it('hands the session actor to a move and a duplicate, which check both Boxes', async () => {
        const agentId = '11111111-1111-4111-8111-111111111111'
        const spaceId = '22222222-2222-4222-8222-222222222222'
        mocks.moveAgentToBox.mockResolvedValue({ ok: true, position: { col: 0, row: 0 } })
        mocks.duplicateAgent.mockResolvedValue({ agent: { id: 'copy', name: 'Copy', disabled_at: null }, schedules: [], triggers: [] })

        await actions.moveAgentAction({ agentId, spaceId })
        await actions.duplicateAgentAction({ agentId, spaceId })

        expect(mocks.moveAgentToBox).toHaveBeenCalledWith(agentId, spaceId, MEMBER, undefined)
        expect(mocks.duplicateAgent).toHaveBeenCalledWith(expect.objectContaining({ actor: MEMBER, agentRowId: agentId, workspaceId: 7, spaceId }))
    })

    it('hands a move the rank the coworker was dropped at in the list', async () => {
        const agentId = '11111111-1111-4111-8111-111111111111'
        const spaceId = '22222222-2222-4222-8222-222222222222'
        mocks.moveAgentToBox.mockResolvedValue({ ok: true, position: { col: 0, row: 0 } })

        await actions.moveAgentAction({ agentId, spaceId, sidebarOrder: 2.5 })

        expect(mocks.moveAgentToBox).toHaveBeenCalledWith(agentId, spaceId, MEMBER, 2.5)
    })
})

describe('the content of a coworker installed from a template', () => {
    it('reads, edits and downloads its skills and system prompt as written, whatever the plan', async () => {
        await expect(skillActions.getSkillAction(AGENT, 'outreach')).resolves.toMatchObject({ body: 'Real procedure' })

        await expect(skillActions.updateSkillAction(AGENT, 'outreach', { body: 'New procedure' })).resolves.toMatchObject({ success: true })
        expect(engine.updateSkill).toHaveBeenCalledWith(conn, 'engine-1', 'outreach', { body: 'New procedure' })

        await expect(skillActions.downloadSkillArchiveAction(AGENT, 'outreach')).resolves.toEqual({ success: true, base64: Buffer.from([1, 2, 3]).toString('base64') })

        await actions.updateAgentConfigAction(AGENT, { soul: 'New soul' })
        expect(engine.patchAgent).toHaveBeenCalledWith(conn, 'engine-1', { soul: 'New soul' })
    })
})

describe('the sites a coworker\'s browser may open (RER-784)', () => {
    it('saves the list on a box that holds a browser to it', async () => {
        await expect(browserSites.updateBrowserAllowedSitesAction(AGENT, ['yorby.ai'])).resolves.toEqual({ success: true })
        expect(engine.patchAgent).toHaveBeenCalledWith(conn, 'engine-1', { browserAllowedSites: ['yorby.ai'] })
        await expect(browserSites.getBrowserSettingsSupportAction(AGENT)).resolves.toEqual({ allowedSites: true, keepConsentBanners: true, freshSession: true })
    })

    it('says the machine needs its update rather than a save an older box would drop', async () => {
        vi.mocked(engine.supportsBrowserAllowedSites).mockResolvedValue(false)
        await expect(browserSites.updateBrowserAllowedSitesAction(AGENT, ['yorby.ai'])).resolves.toMatchObject({ success: false, code: 'browserSitesNeedUpdate' })
        expect(engine.patchAgent).not.toHaveBeenCalled()
        await expect(browserSites.getBrowserSettingsSupportAction(AGENT)).resolves.toMatchObject({ allowedSites: false })
        vi.mocked(engine.supportsBrowserAllowedSites).mockResolvedValue(true)
    })
})

describe('how a coworker\'s browser handles cookies (RER-842)', () => {
    it('saves each setting on a box that holds its browser to it', async () => {
        await expect(browserSites.updateBrowserSettingAction(AGENT, 'browserKeepConsentBanners', true)).resolves.toEqual({ success: true })
        expect(engine.patchAgent).toHaveBeenCalledWith(conn, 'engine-1', { browserKeepConsentBanners: true })
        await expect(browserSites.updateBrowserSettingAction(AGENT, 'browserFreshSession', true)).resolves.toEqual({ success: true })
        expect(engine.patchAgent).toHaveBeenCalledWith(conn, 'engine-1', { browserFreshSession: true })
    })

    it('says the machine needs its update rather than a save an older box would drop', async () => {
        vi.mocked(engine.supportsBrowserKeepConsentBanners).mockResolvedValue(false)
        await expect(browserSites.updateBrowserSettingAction(AGENT, 'browserKeepConsentBanners', true)).resolves.toMatchObject({ success: false, code: 'browserSettingNeedsUpdate' })
        expect(engine.patchAgent).not.toHaveBeenCalled()
        await expect(browserSites.getBrowserSettingsSupportAction(AGENT)).resolves.toEqual({ allowedSites: true, keepConsentBanners: false, freshSession: true })
        vi.mocked(engine.supportsBrowserKeepConsentBanners).mockResolvedValue(true)
    })
})

describe('the backup models of a coworker (RER-747)', () => {
    it('saves its own chain, and null to follow the workspace again, on a box that keeps it', async () => {
        const chain = [{ connectionId: 'codex-1', model: 'gpt-6-sol' }]
        await expect(agentBackups.updateAgentBackupsAction(AGENT, chain)).resolves.toEqual({ success: true })
        expect(engine.patchAgent).toHaveBeenCalledWith(conn, 'engine-1', { backups: chain })
        await expect(agentBackups.updateAgentBackupsAction(AGENT, null)).resolves.toEqual({ success: true })
        expect(engine.patchAgent).toHaveBeenLastCalledWith(conn, 'engine-1', { backups: null })
        await expect(agentBackups.getAgentBackupsSupportAction(AGENT)).resolves.toBe(true)
    })

    it('says the machine needs its update rather than a save an older box would drop', async () => {
        vi.mocked(engine.supportsAgentBackups).mockResolvedValue(false)
        vi.mocked(engine.patchAgent).mockClear()
        await expect(agentBackups.updateAgentBackupsAction(AGENT, [])).resolves.toMatchObject({ success: false, code: 'backupsNeedUpdate' })
        expect(engine.patchAgent).not.toHaveBeenCalled()
        await expect(agentBackups.getAgentBackupsSupportAction(AGENT)).resolves.toBe(false)
        vi.mocked(engine.supportsAgentBackups).mockResolvedValue(true)
    })
})

describe('coworker compaction', () => {
    it('uses manage access and sends only the point, including null for Auto', async () => {
        await expect(compaction.agentSupportsCompactionAction(AGENT)).resolves.toBe(true)
        await expect(compaction.saveAgentCompactionAction(AGENT, 350_000)).resolves.toEqual({ success: true })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith(AGENT, 'manage')
        expect(engine.patchAgent).toHaveBeenCalledWith(conn, 'engine-1', { compactionTriggerTokens: 350_000 })
        await expect(compaction.saveAgentCompactionAction(AGENT, null)).resolves.toEqual({ success: true })
        expect(engine.patchAgent).toHaveBeenLastCalledWith(conn, 'engine-1', { compactionTriggerTokens: null })
    })

    it('refuses an invalid point or an engine that would silently discard the field', async () => {
        await expect(compaction.saveAgentCompactionAction(AGENT, 105_000)).resolves.toMatchObject({ success: false })
        vi.mocked(engine.supportsAgentCompaction).mockResolvedValueOnce(false)
        await expect(compaction.saveAgentCompactionAction(AGENT, 250_000)).resolves.toMatchObject({ success: false, code: 'dataNeedsEngineUpdate' })
        expect(engine.patchAgent).not.toHaveBeenCalled()
    })
})

describe('listWorkspaceRoutinesAction', () => {
    it('leaves out the routines of a coworker the member cannot see', async () => {
        const agents = [
            { id: 'agent-seen', engine_agent_id: 'engine-seen', disabled_at: null },
            { id: 'agent-hidden', engine_agent_id: 'engine-hidden', disabled_at: null },
        ]
        withServiceRole(fakeSupabase(table => (table === 'agents' ? { data: agents } : undefined)))
        mocks.visibleAgentIds.mockResolvedValue(new Set(['agent-seen']))
        mocks.getWorkspaceConnection.mockResolvedValue(conn)

        const { routines } = await routineActions.listWorkspaceRoutinesAction()

        expect(mocks.visibleAgentIds).toHaveBeenCalledWith(MEMBER)
        expect(routines.map(routine => routine.agentId)).toEqual(['agent-seen'])
        expect(engine.listSchedules).toHaveBeenCalledTimes(1)
        expect(engine.listSchedules).toHaveBeenCalledWith(conn, 'engine-seen')
    })
})

describe("listWorkspaceRoutinesAction with the Chief of Staff's own routines", () => {
    const coworker = [{ id: 'agent-seen', engine_agent_id: 'engine-seen', disabled_at: null }]

    beforeEach(() => {
        mocks.visibleAgentIds.mockResolvedValue('all')
        mocks.getWorkspaceConnection.mockResolvedValue(conn)
        vi.mocked(engine.listSchedules).mockClear()
    })

    it('reads them beside the coworkers on a box that keeps them', async () => {
        withServiceRole(fakeSupabase(table => (table === 'agents' ? { data: coworker } : undefined)))
        vi.mocked(engine.supportsForemanCoworker).mockResolvedValueOnce(true)
        await routineActions.listWorkspaceRoutinesAction()
        expect(vi.mocked(engine.listSchedules).mock.calls.map(call => call[1])).toEqual(['engine-seen', 'foreman'])
    })

    it('reads them on a workspace that has no coworker yet', async () => {
        withServiceRole(fakeSupabase(table => (table === 'agents' ? { data: [] } : undefined)))
        vi.mocked(engine.supportsForemanCoworker).mockResolvedValueOnce(true)
        await routineActions.listWorkspaceRoutinesAction()
        expect(vi.mocked(engine.listSchedules).mock.calls.map(call => call[1])).toEqual(['foreman'])
    })

    it('lists nothing, and fails on nothing, with no coworker and no machine', async () => {
        withServiceRole(fakeSupabase(table => (table === 'agents' ? { data: [] } : undefined)))
        mocks.getWorkspaceConnection.mockRejectedValue(new Error('no machine'))
        await expect(routineActions.listWorkspaceRoutinesAction()).resolves.toEqual({ routines: [], canRename: false })
        expect(engine.listSchedules).not.toHaveBeenCalled()
    })
})

describe('answerSecretRequestAction', () => {
    const pendingRequest = [{ id: 'm1', role: 'assistant', parts: [{ type: 'tool-request_secret', toolCallId: 'call-1', input: { secrets: [{ key: 'API_KEY', label: 'API key' }] } }] }]

    beforeEach(() => {
        mocks.assertSessionInWorkspace.mockResolvedValue({ id: 'session-1', agent_id: AGENT, engine_session_id: 'es-1', engine_agent_id: 'engine-1', updated_at: '2026-11-19T08:00:00Z' })
        vi.mocked(engine.getSessionMessages).mockResolvedValue(pendingRequest as never)
    })

    it('stores the key the coworker asked for with use alone', async () => {
        await expect(actions.answerSecretRequestAction('session-1', { API_KEY: 'secret' })).resolves.toEqual({ success: true })
        expect(mocks.resolveAgentTarget).toHaveBeenCalledWith(AGENT)
        expect(engine.updateAgentKeys).toHaveBeenCalledWith(conn, 'engine-1', { set: { API_KEY: 'secret' } })
    })

    it('refuses a key the request does not name', async () => {
        await expect(actions.answerSecretRequestAction('session-1', { API_KEY: 'secret', OTHER_KEY: 'x' })).resolves.toEqual({ success: false, error: 'This coworker did not ask for these credentials', code: 'secretNotRequested' })
        expect(engine.updateAgentKeys).not.toHaveBeenCalled()
    })

    it('refuses when the conversation holds no pending request', async () => {
        vi.mocked(engine.getSessionMessages).mockResolvedValue([{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }] as never)

        await expect(actions.answerSecretRequestAction('session-1', { API_KEY: 'secret' })).resolves.toMatchObject({ success: false })
        expect(engine.updateAgentKeys).not.toHaveBeenCalled()
    })

    it('refuses a session the caller cannot use', async () => {
        mocks.assertSessionInWorkspace.mockRejectedValue(new Error('Session not found'))

        await expect(actions.answerSecretRequestAction('session-1', { API_KEY: 'secret' })).resolves.toEqual({ success: false, error: 'Session not found' })
        expect(engine.updateAgentKeys).not.toHaveBeenCalled()
    })
})

describe('answerForemanSecretRequestAction', () => {
    const request = (input: Record<string, unknown>) => [{ id: 'm1', role: 'assistant', parts: [{ type: 'tool-request_secret', toolCallId: 'call-1', input: { secrets: [{ key: 'OPENAI_API_KEY', label: 'OpenAI key' }], ...input } }] }]

    beforeEach(() => {
        mocks.requireWorkspaceContext.mockResolvedValue({ userId: 'user-2', role: 'member', workspace: { id: 7 } })
        mocks.engineSessionOf.mockResolvedValue({ engineSessionId: 'es-foreman' })
        mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'foreman' })
        mocks.saveSecretsToVault.mockResolvedValue({ id: 'item-openai', name: 'OpenAI key' })
    })

    // Where the key goes is read off the request on the engine, and written with the rights of the
    // person who typed it.
    it('sends the key to the Vault when its form asked for it, and names the entry', async () => {
        vi.mocked(engine.getSessionMessages).mockResolvedValue(request({ vault: { name: 'OpenAI key', agentIds: ['agent-lea'] } }) as never)

        await expect(actions.answerForemanSecretRequestAction('conv-1', { OPENAI_API_KEY: 'sk-test' })).resolves.toEqual({ success: true, vaultEntry: { id: 'item-openai', name: 'OpenAI key' } })
        expect(mocks.saveSecretsToVault).toHaveBeenCalledWith({ name: 'OpenAI key', agentIds: ['agent-lea'] }, { OPENAI_API_KEY: 'sk-test' }, expect.objectContaining({ userId: 'user-2', workspaceId: 7, role: 'member' }))
        expect(engine.updateAgentKeys).not.toHaveBeenCalled()
    })

    it('keeps a key its form did not send to the Vault in its own variables', async () => {
        vi.mocked(engine.getSessionMessages).mockResolvedValue(request({}) as never)

        await expect(actions.answerForemanSecretRequestAction('conv-1', { OPENAI_API_KEY: 'sk-test' })).resolves.toEqual({ success: true })
        expect(engine.updateAgentKeys).toHaveBeenCalledWith(conn, 'foreman', { set: { OPENAI_API_KEY: 'sk-test' } })
        expect(mocks.saveSecretsToVault).not.toHaveBeenCalled()
    })

    it('refuses a key the request does not name, before anything reaches the Vault', async () => {
        vi.mocked(engine.getSessionMessages).mockResolvedValue(request({ vault: { name: 'OpenAI key' } }) as never)

        await expect(actions.answerForemanSecretRequestAction('conv-1', { OTHER_KEY: 'x' })).resolves.toMatchObject({ success: false, code: 'secretNotRequested' })
        expect(mocks.saveSecretsToVault).not.toHaveBeenCalled()
    })

    it('never lets a coworker form choose the Vault', async () => {
        mocks.assertSessionInWorkspace.mockResolvedValue({ id: 'session-1', agent_id: AGENT, engine_session_id: 'es-1' })
        mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'engine-1' })
        vi.mocked(engine.getSessionMessages).mockResolvedValue(request({ vault: { name: 'OpenAI key', sharedWithAll: true } }) as never)

        await expect(actions.answerSecretRequestAction('session-1', { OPENAI_API_KEY: 'sk-test' })).resolves.toMatchObject({ success: false, code: 'secretNotRequested' })
        expect(mocks.saveSecretsToVault).not.toHaveBeenCalled()
        expect(engine.updateAgentKeys).not.toHaveBeenCalled()
    })
})

describe('the runs of a script routine', () => {
    it("keeps the routine's own runs, those without a conversation, from an engine that may not filter", async () => {
        vi.mocked(engine.listRuns).mockResolvedValue([
            { id: 'r1', sessionId: '', triggerSource: 'schedule', triggerSlug: 'sync' },
            { id: 'r2', sessionId: 's2', triggerSource: 'schedule', triggerSlug: 'sync' },
            { id: 'r3', sessionId: '', triggerSource: 'schedule', triggerSlug: 'other' },
        ] as never)

        await expect(routineActions.listScriptRunsAction(AGENT, 'sync')).resolves.toEqual([expect.objectContaining({ id: 'r1' })])
        expect(engine.listRuns).toHaveBeenCalledWith(conn, 'engine-1', { triggerSlug: 'sync', limit: 50 })
    })

    it('reads what a script printed, and nothing of a run that has a conversation', async () => {
        vi.mocked(engine.getRun).mockResolvedValueOnce({ id: 'r1', sessionId: '', output: 'Traceback' } as never)
        await expect(routineActions.getScriptRunOutputAction(AGENT, 'r1')).resolves.toBe('Traceback')
        vi.mocked(engine.getRun).mockResolvedValueOnce({ id: 'r2', sessionId: 's2', output: 'An answer' } as never)
        await expect(routineActions.getScriptRunOutputAction(AGENT, 'r2')).resolves.toBeNull()
    })
})

describe('a routine every N weeks on an engine that predates them', () => {
    it('is refused before the engine is asked, so it never lands as a routine of every week', async () => {
        vi.mocked(engine.supportsScheduleWeeks).mockResolvedValue(false)
        await expect(routineActions.createScheduleAction(AGENT, { name: 'Fortnight', body: 'Report.', cron: '0 9 * * 1', everyWeeks: 2 })).resolves.toMatchObject({ success: false, code: 'everyWeeksRoutineNeedsUpdate' })
        await expect(routineActions.updateScheduleAction(AGENT, 'fortnight', { cron: '0 9 * * 1', everyWeeks: 2 })).resolves.toMatchObject({ success: false, code: 'everyWeeksRoutineNeedsUpdate' })
        expect(engine.createSchedule).not.toHaveBeenCalled()
        expect(engine.updateSchedule).not.toHaveBeenCalled()
    })

    it('still saves a routine of every week', async () => {
        vi.mocked(engine.supportsScheduleWeeks).mockResolvedValue(false)
        await expect(routineActions.updateScheduleAction(AGENT, 'fortnight', { cron: '0 9 * * 1', everyWeeks: 1 })).resolves.toMatchObject({ success: true })
    })
})

describe('a script routine on an engine that predates them', () => {
    const script = { runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures' } as const

    it('is refused before the engine is asked, so it never lands as an instruction for the model', async () => {
        vi.mocked(engine.supportsScriptRoutines).mockResolvedValue(false)
        await expect(routineActions.createScheduleAction(AGENT, { name: 'Sync', body: 'python3 sync.py', cron: '0 * * * *', kind: 'script', script })).resolves.toMatchObject({ success: false, code: 'scriptRoutineNeedsUpdate' })
        await expect(routineActions.updateScheduleAction(AGENT, 'sync', { kind: 'script', script, body: 'python3 sync.py' })).resolves.toMatchObject({ success: false, code: 'scriptRoutineNeedsUpdate' })
        expect(engine.createSchedule).not.toHaveBeenCalled()
        expect(engine.updateSchedule).not.toHaveBeenCalled()
    })

    it('still lets an instruction through', async () => {
        vi.mocked(engine.supportsScriptRoutines).mockResolvedValue(false)
        await expect(routineActions.updateScheduleAction(AGENT, 'sync', { enabled: false })).resolves.toMatchObject({ success: true })
    })
})
