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
import { createAiConnectionAction, exchangeClaudeSubscriptionAction, pollCodexDeviceAuthAction, pollGrokSignInAction, setBackupModelsAction, startClaudeOAuthAction, startCodexDeviceAuthAction, startGrokSignInAction, updateAiConnectionKeysAction } from './workspace-connection.actions'
import { mintGrokSignIn } from '@/lib/engine/sign-in-ticket'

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
