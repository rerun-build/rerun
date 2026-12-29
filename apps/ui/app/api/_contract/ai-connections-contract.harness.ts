import { RERUN_MODELS, OPENCODE_DEFAULT_MODEL } from '@rerun/contracts'
import { vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { CODEX_OAUTH } from '@/lib/engine/codex-oauth'
import { forgetMachine } from '@/lib/engine/engine-memory'
import type { BoxConnection, CreateBoxConnectionInput } from '@/lib/engine/types'
import { CONTRACT_WORKSPACE, contractContext } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

type Rows<T extends keyof Database['public']['Tables']> = Partial<Database['public']['Tables'][T]['Row']>[]
type EngineClient = typeof import('@/lib/engine/client')

// The AI providers screen of the app. The services run for real on a fake database; the machine is
// replaced at its HTTP client, and Anthropic and OpenAI at their sign-in endpoints.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))
const engine = vi.hoisted(() => ({
    listConnections: vi.fn<EngineClient['listConnections']>(),
    supportsOpencode: vi.fn<EngineClient['supportsOpencode']>(),
    supportsCustomProvider: vi.fn<EngineClient['supportsCustomProvider']>(),
    supportsGrok: vi.fn<EngineClient['supportsGrok']>(),
    supportsAntigravity: vi.fn<EngineClient['supportsAntigravity']>(),
    startAntigravitySignIn: vi.fn<EngineClient['startAntigravitySignIn']>(),
    submitAntigravitySignInCode: vi.fn<EngineClient['submitAntigravitySignInCode']>(),
    cancelAntigravitySignIn: vi.fn<EngineClient['cancelAntigravitySignIn']>(),
    supportsKimi: vi.fn<EngineClient['supportsKimi']>(),
    startKimiSignIn: vi.fn<EngineClient['startKimiSignIn']>(),
    pollKimiSignIn: vi.fn<EngineClient['pollKimiSignIn']>(),
    cancelKimiSignIn: vi.fn<EngineClient['cancelKimiSignIn']>(),
    supportsMicrosoft: vi.fn<EngineClient['supportsMicrosoft']>(),
    startMicrosoftSignIn: vi.fn<EngineClient['startMicrosoftSignIn']>(),
    readMicrosoftSignIn: vi.fn<EngineClient['readMicrosoftSignIn']>(),
    createConnection: vi.fn<EngineClient['createConnection']>(),
    patchConnection: vi.fn<EngineClient['patchConnection']>(),
    updateConnectionKeys: vi.fn<EngineClient['updateConnectionKeys']>(),
    setBoxDefault: vi.fn<EngineClient['setBoxDefault']>(),
    getConnectionUsage: vi.fn<EngineClient['getConnectionUsage']>(),
    deleteConnection: vi.fn<EngineClient['deleteConnection']>(),
}))
const providerKeyProblem = vi.hoisted(() => vi.fn<typeof import('@/lib/engine/verify-provider-key').providerKeyProblem>())

vi.mock('@/app/api/_auth/ownership', async importOriginal => {
    const actual = await importOriginal<typeof import('@/app/api/_auth/ownership')>()
    return {
        ...actual,
        requireWorkspaceContext: async () => state.ctx,
    }
})
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
// Rerun Cloud's plans, whatever the build resolves @rerun/cloud/billing to: a self-hosted install has
// no plan to lack, so the no_plan refusal only exists there.
vi.mock('@rerun/cloud/billing', async () => ({
    ...(await vi.importActual<typeof import('@/ee/lib/billing/entitlement')>('@/ee/lib/billing/entitlement')),
    ...(await vi.importActual<typeof import('@/ee/lib/billing/plans')>('@/ee/lib/billing/plans')),
    BILLING_ENABLED: true,
}))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<EngineClient>()), ...engine }))
vi.mock('@/lib/engine/verify-provider-key', () => ({ providerKeyProblem }))
// An empty pool, whichever side @rerun/cloud/engines resolves to.
vi.mock('@rerun/cloud/engines', async importOriginal => ({
    ...(await importOriginal<typeof import('@rerun/cloud/engines')>()),
    claimPoolEngine: async () => ({ ok: false, raced: false, error: 'No machine is available right now, new ones are being prepared. Please try again in a few minutes.' }),
}))

export function boxConnection(fields: Pick<BoxConnection, 'id' | 'name' | 'provider' | 'models'> & Partial<BoxConnection>): BoxConnection {
    return { extraModels: [], createdAt: '2026-11-02T09:00:00.000Z', connected: true, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [], ...fields }
}

export const rerun = boxConnection({ id: 'rerun', name: 'Rerun', provider: 'rerun', models: [RERUN_MODELS.balanced] })
export const claude = boxConnection({
    id: 'cnx-claude',
    name: 'Claude',
    provider: 'claude',
    models: ['claude-opus-5-5', 'claude-sonnet-4-6'],
    planLimits: { windows: [{ kind: 'weekly', label: null, usedPercent: 42, resetsAt: '2026-11-24T08:00:00.000Z' }], capturedAt: '2026-11-19T08:00:00.000Z' },
})
const opencode = boxConnection({ id: 'cnx-oc', name: 'OpenCode', provider: 'opencode', models: [OPENCODE_DEFAULT_MODEL] })
const custom = boxConnection({ id: 'cnx-custom', name: 'Ollama', provider: 'custom', models: ['qwen3:4b'], baseUrl: 'https://llm.atelier-nord.fr/v1', discoveredModels: [{ id: 'qwen3:4b', contextWindow: 32768 }] })

const enginePool: Rows<'engine_pool'> = [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }]
const workspace: Rows<'workspaces'>[number] = { id: 7, name: 'Atelier Nord', plan: 'pro', subscription_status: 'active', boxes_archived_at: null }
// Ada keeps the Rerun model at the top of her pickers; a pin of a connection gone since stays saved.
export const ADA_PINS = [{ connectionId: 'rerun', model: RERUN_MODELS.balanced }, { connectionId: 'cnx-gone', model: 'gpt-5' }]
const members: Rows<'workspace_members'> = [{ workspace_id: 7, user_id: 'user-ada', role: 'admin', pinned_models: ADA_PINS }]

export function openDatabase(overrides: { engine_pool?: Rows<'engine_pool'>; workspaces?: Rows<'workspaces'>; workspace_members?: Rows<'workspace_members'> } = {}, ctx: Partial<WorkspaceContext> = {}) {
    forgetMachine(7)
    const db = fakeSupabase(tableResolver({ engine_pool: enginePool, workspaces: [workspace], users: [], workspace_members: members, ...overrides }))
    state.db = db
    state.ctx = contractContext(db, { workspace: PRO_WORKSPACE, ...ctx })
}

// A paid plan comes with its month of Rerun credit; a lifetime plan with none (RER-498).
const PRO_WORKSPACE = { ...CONTRACT_WORKSPACE, rerun_budget_micros: 10_000_000 }
export const LIFETIME_WORKSPACE = { ...CONTRACT_WORKSPACE, plan: 'lifetime', rerun_budget_micros: 0, rerun_used_micros: 0, rerun_topup_micros: 0 }

// A workspace whose subscription ended: no machine yet, and none to claim.
export const withoutPlan = () => openDatabase({ engine_pool: [], workspaces: [{ ...workspace, subscription_status: 'canceled' }] })

export const asMember = () => openDatabase({}, { role: 'member', boxScope: 'assigned' })

export function providerEndpoints(answers: Record<string, () => Response>) {
    vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>(async input => {
            const url = input instanceof Request ? input.url : String(input)
            const answer = answers[url]
            if (!answer) throw new Error(`Unexpected request to ${url}`)
            return answer()
        })
    )
}

export const claudeToken = () => Response.json({ access_token: 'sk-ant-oat01-access', refresh_token: 'sk-ant-ort01-refresh', expires_in: 28_800 })
export const codexApproved = { [CODEX_OAUTH.devicePollUrl]: () => Response.json({ authorization_code: 'ac_01', code_verifier: 'cv_01' }), [CODEX_OAUTH.tokenUrl]: () => Response.json({ access_token: 'codex-access', refresh_token: 'codex-refresh', id_token: '' }) }

export function resetAiConnectionsContract(): void {
    vi.clearAllMocks()
    vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'contract-secret')
    vi.stubEnv('MOBILE_IOS_OPENCODE_BUILD', '40')
    vi.stubEnv('MOBILE_IOS_CUSTOM_BUILD', '50')
    openDatabase()
    engine.listConnections.mockResolvedValue({ connections: [claude, opencode, custom, rerun], default: { connectionId: 'cnx-claude', model: 'claude-sonnet-4-6' }, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: false, routes: [] }, spaceRoutes: {} })
    engine.supportsOpencode.mockResolvedValue(true)
    engine.supportsCustomProvider.mockResolvedValue(true)
    engine.supportsGrok.mockResolvedValue(true)
    engine.supportsAntigravity.mockResolvedValue(false)
    engine.supportsKimi.mockResolvedValue(false)
    engine.supportsMicrosoft.mockResolvedValue(false)
    engine.createConnection.mockImplementation(async (_conn, params: CreateBoxConnectionInput) => boxConnection({ id: `cnx-${params.provider}-2`, name: params.name, provider: params.provider, models: params.models }))
    engine.patchConnection.mockImplementation(async (_conn, id, patch) => ({ ...claude, id, ...patch }))
    engine.updateConnectionKeys.mockResolvedValue(['CLAUDE_CODE_OAUTH_TOKEN'])
    engine.setBoxDefault.mockResolvedValue(undefined)
    engine.getConnectionUsage.mockResolvedValue({ agents: [{ id: 'agent-scout', name: 'Scout' }], automations: [{ agentId: 'agent-scout', kind: 'schedule', slug: 'monday-leads' }], isBoxDefault: true })
    engine.deleteConnection.mockResolvedValue({ agents: [{ id: 'agent-scout', name: 'Scout' }], automations: [], isBoxDefault: false })
    providerKeyProblem.mockResolvedValue(null)
}

export function restoreAiConnectionsContract(): void {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
}

export { engine, state }
