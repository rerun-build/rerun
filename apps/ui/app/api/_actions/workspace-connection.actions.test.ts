import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { assertRoleHolds, requirePermission } from '@/app/api/_auth/permissions'
import { NoPlanError } from '@/app/api/_services/capacity.service'
import { ensureWorkspaceEngine, findWorkspaceEngine, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import * as engine from '@/lib/engine/client'
import { providerKeyProblem } from '@/lib/engine/verify-provider-key'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelKimiSignInAction, createAiConnectionAction, exchangeClaudeSubscriptionAction, pollCodexDeviceAuthAction, pollGrokSignInAction, pollKimiSignInAction, setBackupModelsAction, startClaudeOAuthAction, startCodexDeviceAuthAction, startGrokSignInAction, startKimiSignInAction, updateAiConnectionKeysAction } from './workspace-connection.actions'
import { mintGrokSignIn, mintKimiSignIn } from '@/lib/engine/sign-in-ticket'

// The lifetime plans only exist on Rerun Cloud: pinned to ee/, whatever the build resolves @rerun/cloud/billing to.
vi.mock('@rerun/cloud/billing', async importOriginal => ({
    ...(await importOriginal<object>()),
    isClaudePlanOffered: (await vi.importActual<typeof import('@/ee/lib/billing/plans')>('@/ee/lib/billing/plans')).isClaudePlanOffered,
}))
vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceId: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn(), assertRoleHolds: vi.fn() }))
vi.mock('@/lib/workspace/features.server', () => ({ requireFeatureContext: vi.fn(async () => ({ workspace: { id: 7 }, userId: 'user-ada', role: 'admin', boxScope: 'all' })) }))
vi.mock('@/app/api/_services/capacity.service', () => ({
    NoPlanError: class NoPlanError extends Error {
        constructor(readonly code = 'noActivePlan') {
            super('This workspace has no active plan.')
        }
    },
}))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ ensureWorkspaceEngine: vi.fn(), findWorkspaceEngine: vi.fn(), getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({
    createConnection: vi.fn(),
    deleteConnection: vi.fn(),
    getConnectionUsage: vi.fn(),
    listConnections: vi.fn(),
    patchConnection: vi.fn(),
    setBoxBackups: vi.fn(),
    setBoxDefault: vi.fn(),
    supportsGrok: vi.fn(),
    supportsKimi: vi.fn(),
    startKimiSignIn: vi.fn(),
    pollKimiSignIn: vi.fn(),
    cancelKimiSignIn: vi.fn(),
    updateConnectionKeys: vi.fn(),
}))
vi.mock('@/lib/engine/verify-provider-key', () => ({ providerKeyProblem: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/claude-oauth', () => ({ buildClaudeAuthorize: vi.fn(), exchangeClaudeCode: vi.fn() }))
vi.mock('@/lib/engine/codex-oauth', () => ({ codexKeysFrom: vi.fn(), pollCodexDeviceAuth: vi.fn(), startCodexDeviceAuth: vi.fn() }))
vi.mock('@/lib/engine/grok-oauth', async importOriginal => ({ ...(await importOriginal<object>()), pollGrokDeviceAuth: vi.fn(), startGrokDeviceAuth: vi.fn() }))

const conn = { baseUrl: 'https://engine.test', apiKey: 'box-key' }
const params = { name: 'Anthropic', provider: 'anthropic' as const, models: [], extraModels: [], keys: { ANTHROPIC_API_KEY: 'sk-ant-api03-key' } }
const created = { id: 'cnx', name: 'Anthropic', provider: 'anthropic', models: [], extraModels: [], createdAt: '', connected: true, credentialRejected: false, planLimits: null }

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireWorkspaceId).mockResolvedValue(7)
    vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 }, role: 'admin' } as never)
    vi.mocked(providerKeyProblem).mockResolvedValue(null)
    vi.mocked(engine.createConnection).mockResolvedValue(created as never)
})

function workspaceOnPlan(plan: string) {
    withServiceRole(fakeSupabase(table => (table === 'workspaces' ? { data: { plan } } : undefined)))
}

describe('createAiConnectionAction with the Claude plan', () => {
    const claude = { name: 'Claude', provider: 'claude' as const, models: [], extraModels: [], keys: {} }

    it('refuses it on a restricted lifetime workspace, before reaching the machine', async () => {
        workspaceOnPlan('lifetime_restricted')
        await expect(createAiConnectionAction(claude)).resolves.toMatchObject({ success: false, code: 'claudePlanNotOffered' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it.each(['base', 'lifetime'])('creates it on the %s plan', async plan => {
        workspaceOnPlan(plan)
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i', conn, managed: true })
        await expect(createAiConnectionAction(claude)).resolves.toMatchObject({ success: true })
        expect(engine.createConnection).toHaveBeenCalledWith(conn, claude)
    })
})

describe('createAiConnectionAction', () => {
    it('refuses a member who is not an admin, before reaching the machine', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new AuthorizationError('adminOnlyAiProviders'))
        await expect(createAiConnectionAction(params)).resolves.toEqual({ success: false, error: 'Only an admin can manage AI providers', code: 'adminOnlyAiProviders' })
        expect(findWorkspaceEngine).not.toHaveBeenCalled()
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('creates on the machine the workspace already has', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i', conn, managed: true })
        await expect(createAiConnectionAction(params)).resolves.toEqual({ success: true, connection: created })
        expect(ensureWorkspaceEngine).not.toHaveBeenCalled()
        expect(engine.createConnection).toHaveBeenCalledWith(conn, params)
    })

    it('claims the machine of a workspace on a plan that never needed one yet', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue(null)
        vi.mocked(ensureWorkspaceEngine).mockResolvedValue({ ok: true, instanceId: 'i' })
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
        await expect(createAiConnectionAction(params)).resolves.toMatchObject({ success: true })
        expect(ensureWorkspaceEngine).toHaveBeenCalledWith(7)
        expect(engine.createConnection).toHaveBeenCalledWith(conn, params)
    })

    it('offers the trial to a workspace with no plan, instead of a machine error', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue(null)
        vi.mocked(ensureWorkspaceEngine).mockRejectedValue(new NoPlanError())
        await expect(createAiConnectionAction(params)).resolves.toEqual({ success: false, error: 'Start your free trial to connect your own Claude plan or API key.', code: 'trialToConnectClaude', reason: 'no_plan' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('tells a workspace an organization put away that it is paused, with no trial to start', async () => {
        vi.mocked(ensureWorkspaceEngine).mockRejectedValue(new NoPlanError('managedWorkspacePaused'))
        await expect(createAiConnectionAction(params)).resolves.toMatchObject({ success: false, code: 'managedWorkspacePaused', reason: 'no_plan' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('passes on why no machine could be claimed', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue(null)
        vi.mocked(ensureWorkspaceEngine).mockResolvedValue({ ok: false, error: 'No machine is available right now' })
        await expect(createAiConnectionAction(params)).resolves.toEqual({ success: false, error: 'No machine is available right now' })
    })

    it('stores nothing when the provider turns the key down', async () => {
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i', conn, managed: true })
        vi.mocked(providerKeyProblem).mockResolvedValue({ code: 'providerKeyRejected', params: { provider: 'Anthropic' } })
        await expect(createAiConnectionAction(params)).resolves.toEqual({ success: false, error: 'Anthropic turned this key down. Check it was copied in full and is still active.', code: 'providerKeyRejected', params: { provider: 'Anthropic' } })
        expect(providerKeyProblem).toHaveBeenCalledWith('anthropic', params.keys, undefined)
        expect(engine.createConnection).not.toHaveBeenCalled()
    })
})

describe('updateAiConnectionKeysAction', () => {
    beforeEach(() => {
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(engine.listConnections).mockResolvedValue({ connections: [{ ...created, provider: 'openrouter', baseUrl: 'https://router.example.com' }], default: null } as never)
    })

    it('checks the new key against the provider of the connection it replaces', async () => {
        vi.mocked(providerKeyProblem).mockResolvedValue({ code: 'providerKeyRejected', params: { provider: 'OpenRouter' } })
        await expect(updateAiConnectionKeysAction('cnx', { set: { OPENROUTER_API_KEY: 'bad' } })).resolves.toEqual({ success: false, error: 'OpenRouter turned this key down. Check it was copied in full and is still active.', code: 'providerKeyRejected', params: { provider: 'OpenRouter' } })
        expect(providerKeyProblem).toHaveBeenCalledWith('openrouter', { OPENROUTER_API_KEY: 'bad' }, 'https://router.example.com')
        expect(engine.updateConnectionKeys).not.toHaveBeenCalled()
    })

    it('saves an accepted key, and asks nothing for a removal alone', async () => {
        await expect(updateAiConnectionKeysAction('cnx', { set: { OPENROUTER_API_KEY: 'good' } })).resolves.toEqual({ success: true })
        await expect(updateAiConnectionKeysAction('cnx', { remove: ['OPENROUTER_API_KEY'] })).resolves.toEqual({ success: true })
        expect(engine.listConnections).toHaveBeenCalledTimes(1)
        expect(engine.updateConnectionKeys).toHaveBeenCalledTimes(2)
    })
})

describe('setBackupModelsAction', () => {
    const next = { backups: [{ connectionId: 'cnx', model: 'claude-opus-5-5' }], rerunCreditLastResort: false }

    it('writes the list to the workspace machine for an admin', async () => {
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn as never)

        expect(await setBackupModelsAction(next)).toEqual({ success: true })
        expect(assertRoleHolds).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-ada' }), 'ai.routing', 'adminOnlyAiProviders')
        expect(engine.setBoxBackups).toHaveBeenCalledWith(conn, next)
    })

    it('refuses a member before reaching the machine', async () => {
        vi.mocked(assertRoleHolds).mockImplementationOnce(() => {
            throw new AuthorizationError('adminOnlyAiProviders')
        })

        expect(await setBackupModelsAction(next)).toMatchObject({ success: false })
        expect(engine.setBoxBackups).not.toHaveBeenCalled()
    })
})

// The keys of a Claude or Codex plan come back to the browser: a role without the AI providers
// permission never starts nor finishes the sign-in.
describe('the Claude and Codex sign-ins of the web dialog', () => {
    it('refuses a member before reaching the provider', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new AuthorizationError('adminOnlyAiProviders'))
        const claude = await import('@/lib/engine/claude-oauth')
        const codex = await import('@/lib/engine/codex-oauth')

        await expect(startClaudeOAuthAction()).rejects.toMatchObject({ code: 'adminOnlyAiProviders' })
        await expect(exchangeClaudeSubscriptionAction('code', 'verifier', 'state')).resolves.toMatchObject({ success: false, code: 'adminOnlyAiProviders' })
        await expect(startCodexDeviceAuthAction()).resolves.toMatchObject({ ok: false, code: 'adminOnlyAiProviders' })
        await expect(pollCodexDeviceAuthAction('device', 'ABCD-EFGH')).resolves.toMatchObject({ status: 'error', code: 'adminOnlyAiProviders' })
        expect(requirePermission).toHaveBeenCalledWith('ai.providers', 'adminOnlyAiProviders')
        expect(claude.buildClaudeAuthorize).not.toHaveBeenCalled()
        expect(claude.exchangeClaudeCode).not.toHaveBeenCalled()
        expect(codex.startCodexDeviceAuth).not.toHaveBeenCalled()
        expect(codex.pollCodexDeviceAuth).not.toHaveBeenCalled()
    })
})

// The browser starts and polls the Grok sign-in like the app does: it holds a sealed ticket, and the
// hub stores the connection itself. No device code and no token ever come back to it.
describe('the Grok sign-in of the web dialog', () => {
    beforeEach(async () => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'actions-secret')
        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 }, userId: 'user-ada', role: 'admin' } as never)
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i', conn, managed: true })
        vi.mocked(engine.supportsGrok).mockResolvedValue(true)
        vi.mocked(engine.listConnections).mockResolvedValue({ connections: [], default: null, backups: { backups: [], rerunCreditLastResort: false } } as never)
        vi.mocked(engine.createConnection).mockResolvedValue({ ...created, id: 'cnx-grok', provider: 'grok' } as never)
        const oauth = await import('@/lib/engine/grok-oauth')
        vi.mocked(oauth.startGrokDeviceAuth).mockResolvedValue({ deviceCode: 'xai-device-code', userCode: 'N4FS-5STQ', verificationUrl: 'https://accounts.x.ai/oauth2/device', pollIntervalMs: 5000, expiresAt: Date.now() + 1_800_000 })
        vi.mocked(oauth.pollGrokDeviceAuth).mockResolvedValue({ accessToken: 'grok-access', refreshToken: 'grok-refresh', idToken: '', accountId: 'xai-user', expiresAt: Date.now() + 21_600_000 })
    })

    it('starts with a ticket that does not show the device code', async () => {
        const start = await startGrokSignInAction()
        expect(start).toMatchObject({ ok: true, userCode: 'N4FS-5STQ', ticket: expect.any(String) })
        expect(JSON.stringify(start)).not.toContain('xai-device-code')
    })

    it('stores the approved sign-in on the machine and answers with the connection alone', async () => {
        const answer = await pollGrokSignInAction({ ticket: mintGrokSignIn('user-ada', 7, { deviceCode: 'xai-device-code', expiresAt: Date.now() + 1_800_000 }) })
        expect(answer).toEqual({ status: 'connected', connectionId: 'cnx-grok' })
        expect(engine.createConnection).toHaveBeenCalledWith(conn, expect.objectContaining({ provider: 'grok', keys: expect.objectContaining({ GROK_OAUTH_TOKEN: 'grok-access', GROK_OAUTH_REFRESH_TOKEN: 'grok-refresh' }) }))
    })

    it('tells the browser when xAI asks for more room between polls', async () => {
        const oauth = await import('@/lib/engine/grok-oauth')
        const ticket = mintGrokSignIn('user-ada', 7, { deviceCode: 'xai-device-code', expiresAt: Date.now() + 1_800_000 })
        vi.mocked(oauth.pollGrokDeviceAuth).mockResolvedValue('pending')
        await expect(pollGrokSignInAction({ ticket })).resolves.toEqual({ status: 'pending' })
        vi.mocked(oauth.pollGrokDeviceAuth).mockResolvedValue('slow_down')
        await expect(pollGrokSignInAction({ ticket })).resolves.toEqual({ status: 'pending', slowDown: true })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('refuses a member who is not an admin, and a ticket from another workspace', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new AuthorizationError('adminOnlyAiProviders'))
        await expect(startGrokSignInAction()).resolves.toMatchObject({ ok: false, code: 'adminOnlyAiProviders' })
        await expect(pollGrokSignInAction({ ticket: 'x' })).resolves.toMatchObject({ status: 'error', code: 'adminOnlyAiProviders' })

        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 8 }, userId: 'user-ada', role: 'admin' } as never)
        await expect(pollGrokSignInAction({ ticket: mintGrokSignIn('user-ada', 7, { deviceCode: 'xai-device-code', expiresAt: Date.now() + 1_800_000 }) })).resolves.toMatchObject({ status: 'error' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('never takes a Grok token pasted by hand', async () => {
        await expect(createAiConnectionAction({ name: 'Grok', provider: 'grok', models: [], extraModels: [], keys: { GROK_OAUTH_TOKEN: 'pasted' } })).resolves.toMatchObject({ success: false, code: 'grokSignInOnly' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })
})

// The browser holds a sealed ticket naming the machine's sign-in, and polls the machine through the hub
// until Kimi approves. The machine stores the connection: no token ever comes back to the browser.
describe('the Kimi Code sign-in of the web dialog', () => {
    const kimiTicket = (signInId = 'kimi-session-1') => mintKimiSignIn('user-ada', 7, { signInId, expiresAt: Date.now() + 1_800_000, name: 'Kimi' })
    const kimiList = (connections: object[]) => ({ connections, default: null, backups: { backups: [], rerunCreditLastResort: false } }) as never

    beforeEach(() => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'actions-secret')
        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 7 }, userId: 'user-ada', role: 'admin' } as never)
        vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i', conn, managed: true })
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(engine.supportsKimi).mockResolvedValue(true)
        vi.mocked(engine.listConnections).mockResolvedValue(kimiList([]))
        vi.mocked(engine.startKimiSignIn).mockResolvedValue({ signInId: 'kimi-session-1', verificationUrl: 'https://www.kimi.com/code/authorize_device', userCode: 'WXYZ-1234', expiresAt: Date.now() + 1_800_000, pollIntervalMs: 5000 })
        vi.mocked(engine.pollKimiSignIn).mockResolvedValue({ status: 'pending' })
        vi.mocked(engine.cancelKimiSignIn).mockResolvedValue(undefined)
    })

    it("starts with Kimi's code and a ticket that does not show the machine's session", async () => {
        const start = await startKimiSignInAction()
        expect(start).toMatchObject({ ok: true, userCode: 'WXYZ-1234', verificationUrl: 'https://www.kimi.com/code/authorize_device', pollIntervalMs: 5000, ticket: expect.any(String) })
        expect(JSON.stringify(start)).not.toContain('kimi-session-1')
    })

    it('says the machine has to update first, and lets the previous code go when a new one is asked', async () => {
        vi.mocked(engine.supportsKimi).mockResolvedValueOnce(false)
        await expect(startKimiSignInAction()).resolves.toMatchObject({ ok: false, code: 'kimiNeedsUpdate' })
        expect(engine.startKimiSignIn).not.toHaveBeenCalled()

        await expect(startKimiSignInAction(kimiTicket('kimi-session-0'))).resolves.toMatchObject({ ok: true })
        expect(engine.cancelKimiSignIn).toHaveBeenCalledWith(conn, 'kimi-session-0')
    })

    it('answers pending until Kimi approves, then the connection the machine stored', async () => {
        const ticket = kimiTicket()
        await expect(pollKimiSignInAction({ ticket })).resolves.toEqual({ status: 'pending' })
        vi.mocked(engine.pollKimiSignIn).mockResolvedValue({ status: 'connected', connectionId: 'cnx-kimi' })
        await expect(pollKimiSignInAction({ ticket })).resolves.toEqual({ status: 'connected', connectionId: 'cnx-kimi' })
        expect(engine.pollKimiSignIn).toHaveBeenCalledWith(conn, 'kimi-session-1', { name: 'Kimi' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('signs a Kimi connection in again, never another provider', async () => {
        vi.mocked(engine.listConnections).mockResolvedValue(kimiList([{ ...created, id: 'cnx-kimi', provider: 'kimi' }, { ...created, id: 'cnx-claude', provider: 'claude' }]))
        await pollKimiSignInAction({ ticket: kimiTicket(), connectionId: 'cnx-kimi' })
        expect(engine.pollKimiSignIn).toHaveBeenCalledWith(conn, 'kimi-session-1', { connectionId: 'cnx-kimi' })
        await expect(pollKimiSignInAction({ ticket: kimiTicket(), connectionId: 'cnx-claude' })).resolves.toMatchObject({ status: 'error', code: 'signInOtherProvider' })
        expect(engine.pollKimiSignIn).toHaveBeenCalledTimes(1)
    })

    it('refuses a member who is not an admin, and a ticket from another workspace', async () => {
        vi.mocked(requirePermission).mockRejectedValue(new AuthorizationError('adminOnlyAiProviders'))
        await expect(startKimiSignInAction()).resolves.toMatchObject({ ok: false, code: 'adminOnlyAiProviders' })
        await expect(pollKimiSignInAction({ ticket: 'x' })).resolves.toMatchObject({ status: 'error', code: 'adminOnlyAiProviders' })

        vi.mocked(requirePermission).mockResolvedValue({ workspace: { id: 8 }, userId: 'user-ada', role: 'admin' } as never)
        await expect(pollKimiSignInAction({ ticket: kimiTicket() })).resolves.toMatchObject({ status: 'error' })
        expect(engine.pollKimiSignIn).not.toHaveBeenCalled()
    })

    it('lets the machine go of a sign-in the dialog closed on', async () => {
        await cancelKimiSignInAction(kimiTicket())
        expect(engine.cancelKimiSignIn).toHaveBeenCalledWith(conn, 'kimi-session-1')
    })

    it('never takes a Kimi token pasted by hand', async () => {
        await expect(createAiConnectionAction({ name: 'Kimi', provider: 'kimi', models: [], extraModels: [], keys: { KIMI_OAUTH_REFRESH_TOKEN: 'pasted' } })).resolves.toMatchObject({ success: false, code: 'kimiSignInOnly' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })
})
