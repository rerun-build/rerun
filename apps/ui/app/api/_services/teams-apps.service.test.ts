import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memberActor } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { readCoworkerAppAccess } from '@/app/api/_services/coworker-app-access.service'
import { installService } from '@/app/api/_services/services.service'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { unbindConnection } from '@/lib/apps/bindings'
import { openBotSecrets, sealBotSecrets } from '@/lib/apps/teams/connections'
import { sealAdminInvite, sealSignInState } from '@/lib/apps/teams/oauth-state'
import { forgetAppTokens } from '@/lib/apps/teams/tokens'
import { sealSecret } from '@/lib/auth/two-step/seal'
import { fakeMicrosoft, type MicrosoftAnswer, type MicrosoftCall } from '@/test/fake-microsoft'
import { withServiceRole } from '@/test/service-role'
import { fakeTables } from '@/test/supabase-fake'
import { addCoworkerToTeams, disconnectTeams, finishTeamsSignIn, getTeamsSetup, readTeamsInvite, removeCoworkerFromTeams, startTeamsSignIn } from './teams-apps.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', () => ({ memberActor: vi.fn(), can: (actor: { may: boolean }) => actor.may }))
vi.mock('@/app/api/_auth/ownership', () => ({ AuthorizationError: class AuthorizationError extends Error {}, requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ assertPermissionOnAgent: vi.fn() }))
vi.mock('@/app/api/_services/coworker-app-access.service', () => ({ readCoworkerAppAccess: vi.fn() }))
vi.mock('@/app/api/_services/getting-started.service', () => ({ markWorkToolConnected: vi.fn() }))
vi.mock('@/app/api/_services/apps.service', async importOriginal => {
    const { AppActionError, assertCanConnect } = await importOriginal<typeof import('@/app/api/_services/apps.service')>()
    return {
        AppActionError,
        assertCanConnect,
        ensureWorkspaceApp: vi.fn(async (client: { from: (table: string) => { insert: (row: object) => Promise<unknown> } }) => {
            if (!tables.workspace_apps.length) await client.from('workspace_apps').insert({ workspace_id: 7, app_slug: 'teams' })
        }),
        openConnection: vi.fn(async () => {
            tables.app_connections.push({ id: 'c-new', workspace_id: 7, app_slug: 'teams', status: 'connecting', provider_credentials: null })
            return 'c-new'
        }),
    }
})
vi.mock('@/app/api/_services/services.service', () => ({ installService: vi.fn(async () => ({})) }))
vi.mock('@/lib/apps/bindings', () => ({ syncAppConnector: vi.fn(async () => 1), unbindConnection: vi.fn(async () => {}) }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun', appUrl: 'https://app.rerun.test' })) }))
vi.mock('@/lib/brand/links', () => ({ brandTerms: () => null }))
vi.mock('@rerun/cloud/tasks', () => ({ triggerTask: vi.fn() }))

type Row = Record<string, unknown>
let tables: Record<string, Row[]>

const SIGNED_IN = () => ({ workspace_id: 7, app_slug: 'teams', status: 'active', provider_team_id: 'acme', provider_team_name: 'Acme', provider_credentials: sealSecret(JSON.stringify({ refreshToken: 'r', accessToken: 'admin-token', expiresAt: Date.now() + 3_600_000 })) })

function workspace(rows: Record<string, Row[]> = {}) {
    tables = { workspaces: [{ id: 7, name: 'Acme team' }], workspace_apps: [SIGNED_IN()], app_connections: [], app_connection_agents: [], quotas: [], agents: [{ id: 'agent-1', name: 'Léa', description: 'Sales assistant.' }], ...rows }
    const db = fakeTables(tables)
    withServiceRole(db)
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: 7 }, userId: 'user-1', supabase: db.client } as never)
}

vi.mock('@/lib/apps/connections', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/connections')>()), claimQuota: vi.fn(async () => true) }))

const claims = (tid: string) => `x.${Buffer.from(JSON.stringify({ tid, preferred_username: 'admin@acme.test' })).toString('base64url')}.x`

function microsoftAnswers(call: MicrosoftCall): MicrosoftAnswer | undefined {
    if (call.url.endsWith('/organizations/oauth2/v2.0/token')) return { json: { access_token: 'admin-token', refresh_token: 'refresh-1', expires_in: 3600, id_token: claims('acme') } }
    if (call.url.includes('/organization?')) return { json: { value: [{ displayName: 'Acme' }] } }
    if (call.url.endsWith('/applications')) return { json: { appId: 'bot-lea', id: 'obj-1' } }
    if (call.url.endsWith('/addPassword')) return { json: { secretText: 'bot-secret', endDateTime: '2028-12-31T00:00:00Z' } }
    if (call.url.endsWith('/teamsApps')) return { json: { id: 'cat-1' } }
    return undefined
}

let microsoft: ReturnType<typeof fakeMicrosoft>

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('TWO_STEP_SEAL_KEY', 'teams-apps-service-test-key')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.rerun.test')
    forgetAppTokens()
    microsoft = fakeMicrosoft(microsoftAnswers)
    vi.mocked(assertPermissionOnAgent).mockImplementation(async agentId => ({ agent: { id: agentId, kind: 'coworker' } }) as never)
    vi.mocked(readCoworkerAppAccess).mockResolvedValue({ entitled: true, boxesArchived: false, app: null })
    vi.mocked(memberActor).mockResolvedValue({ may: true } as never)
    workspace()
})

describe('the sign-in of the Teams admin', () => {
    const answer = (more: object = {}) => ({ state: sealSignInState({ workspaceId: 7, userId: 'user-1', nonce: 'n1' }), nonce: 'n1', code: 'code-1', error: null, ...more })

    it('says where it stands', async () => {
        expect(await getTeamsSetup()).toMatchObject({ status: 'connected', organization: 'Acme' })
        workspace({ workspace_apps: [{ ...SIGNED_IN(), provider_credentials: null }] })
        expect(await getTeamsSetup()).toMatchObject({ status: 'expired', organization: 'Acme' })
        workspace({ workspace_apps: [] })
        expect(await getTeamsSetup()).toMatchObject({ status: 'new', organization: null })
    })

    it('names the workspace to the admin before Microsoft, and only while the invite holds', async () => {
        const invite = sealAdminInvite({ workspaceId: 7, userId: 'user-1' })
        expect(await readTeamsInvite(invite)).toEqual({ workspaceName: 'Acme team', brandName: 'Rerun' })
        const started = await startTeamsSignIn(invite, 'n1')
        expect(new URL(started!.authorizeUrl).searchParams.get('redirect_uri')).toBe('https://app.rerun.test/api/apps/teams/oauth/callback')
        vi.mocked(memberActor).mockResolvedValue({ may: false } as never)
        expect(await readTeamsInvite(invite)).toBeNull()
        expect(await startTeamsSignIn(invite, 'n1')).toBeNull()
        expect(await readTeamsInvite('forged')).toBeNull()
    })

    it('keeps the organization and its sign-in, sealed', async () => {
        workspace({ workspace_apps: [] })
        expect(await finishTeamsSignIn(answer())).toEqual({ status: 'connected' })
        expect(tables.workspace_apps[0]).toMatchObject({ provider_team_id: 'acme', provider_team_name: 'Acme' })
        expect(String(tables.workspace_apps[0].provider_credentials)).not.toContain('refresh-1')
    })

    it('takes an answer only in the browser that left for Microsoft', async () => {
        expect(await finishTeamsSignIn(answer({ nonce: 'n-other' }))).toEqual({ status: 'refused', code: 'expired' })
        expect(await finishTeamsSignIn(answer({ nonce: null }))).toEqual({ status: 'refused', code: 'expired' })
        expect(await finishTeamsSignIn(answer({ state: sealAdminInvite({ workspaceId: 7, userId: 'user-1' }) }))).toEqual({ status: 'refused', code: 'expired' })
        expect(await finishTeamsSignIn(answer({ code: null, error: 'access_denied' }))).toEqual({ status: 'refused', code: 'notAllowed' })
        expect(microsoft.calls).toEqual([])
    })

    it('refuses another organization while coworkers are in the first', async () => {
        const globex = { ...SIGNED_IN(), provider_team_id: 'globex', provider_team_name: 'Globex' }
        workspace({ workspace_apps: [{ ...globex }], app_connections: [{ id: 'c1', workspace_id: 7, app_slug: 'teams', status: 'connected' }] })
        // The fake counts no rows by itself.
        const db = fakeTables(tables)
        const from = db.client.from.bind(db.client)
        db.client.from = ((table: string) => (table === 'app_connections' ? { select: () => ({ eq: () => ({ eq: () => ({ neq: async () => ({ count: 1, error: null }) }) }) }) } : from(table as never))) as never
        withServiceRole(db)
        expect(await finishTeamsSignIn(answer())).toEqual({ status: 'refused', code: 'otherOrganization' })
        expect(tables.workspace_apps[0].provider_team_id).toBe('globex')
    })
})

describe('addCoworkerToTeams', () => {
    it('creates its bot, publishes its app, and binds it with its three events on', async () => {
        await expect(addCoworkerToTeams('agent-1')).resolves.toEqual({ connectionId: 'c-new' })

        expect(microsoft.to('/botServices/rerun-cnew?', 'PUT')[0].body).toMatchObject({ sku: { name: 'F0' }, properties: { displayName: 'Léa', msaAppId: 'bot-lea', msaAppType: 'SingleTenant', msaAppTenantId: 'rerun-tenant', endpoint: 'https://app.rerun.test/api/webhooks/teams/c-new' } })
        expect(microsoft.to('/channels/MsTeamsChannel', 'PUT')).toHaveLength(1)
        expect(microsoft.to('/teamsApps', 'POST')[0].token).toBe('admin-token')
        const [row] = tables.app_connections
        expect(row).toMatchObject({ status: 'connected', label: 'Léa', provider_account_id: 'bot-lea' })
        expect(openBotSecrets(row.provider_credentials as string)).toMatchObject({ tenantId: 'acme', clientSecret: 'bot-secret', catalogAppId: 'cat-1', version: 1 })
        expect(tables.app_connection_agents).toEqual([{ agent_id: 'agent-1', app_slug: 'teams', connection_id: 'c-new', wake_on_events: ['dm', 'mention', 'thread'] }])
        expect(installService).toHaveBeenCalledWith('agent-1', 'teams-pro', {}, undefined, { kind: 'workspace', workspaceId: 7 })
    })

    it('creates nothing at Microsoft without the admin’s sign-in', async () => {
        workspace({ workspace_apps: [{ ...SIGNED_IN(), provider_credentials: null }] })
        await expect(addCoworkerToTeams('agent-1')).rejects.toMatchObject({ code: 'teamsSignInNeeded' })
        expect(microsoft.calls).toEqual([])
        expect(tables.app_connections).toEqual([])
    })

    it('leaves nothing behind when the organization refuses the app, and says so', async () => {
        microsoft = fakeMicrosoft(call => (call.url.endsWith('/teamsApps') ? { status: 403, json: { error: { code: 'Forbidden', message: 'no' } } } : microsoftAnswers(call)))
        await expect(addCoworkerToTeams('agent-1')).rejects.toMatchObject({ code: 'teamsCannotPublish' })
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted', provider_credentials: null })
        expect(microsoft.calls.filter(call => call.method === 'DELETE')).toHaveLength(2)
    })

    it('does not blame the organization when it is Rerun’s own Azure that refuses', async () => {
        microsoft = fakeMicrosoft(call => (call.method === 'PUT' ? { status: 403, json: { error: { code: 'AuthorizationFailed', message: 'no' } } } : microsoftAnswers(call)))
        await expect(addCoworkerToTeams('agent-1')).rejects.toMatchObject({ code: 'teamsAppRefused' })
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted' })
    })

    it('leaves to the daily task an app Microsoft does not show yet', async () => {
        vi.useFakeTimers()
        try {
            microsoft = fakeMicrosoft(call => (call.url.includes('/botServices/') && call.method === 'PUT' ? { status: 403 } : call.url.endsWith('/applications/obj-1') ? { status: 404 } : microsoftAnswers(call)))
            const added = expect(addCoworkerToTeams('agent-1')).rejects.toMatchObject({ code: 'teamsAppRefused' })
            await vi.runAllTimersAsync()
            await added
            expect(tables.app_connections[0].status).toBe('deleted')
            expect(openBotSecrets(tables.app_connections[0].provider_credentials as string)?.objectId).toBe('obj-1')
        } finally {
            vi.useRealTimers()
        }
    })

    it('leaves the Chief of Staff in the app', async () => {
        vi.mocked(assertPermissionOnAgent).mockResolvedValue({ agent: { id: 'agent-0', kind: 'foreman' } } as never)
        await expect(addCoworkerToTeams('agent-0')).rejects.toMatchObject({ code: 'teamsCoworkersOnly' })
    })
})

const inTeams = () => ({ id: 'c1', workspace_id: 7, app_slug: 'teams', status: 'connected', provider_account_id: 'bot-lea', provider_credentials: sealBotSecrets({ tenantId: 'acme', objectId: 'obj-1', botName: 'rerun-c1', clientSecret: 's', catalogAppId: 'cat-1', version: 1 }) })

describe('removeCoworkerFromTeams', () => {
    it('takes everything off at Microsoft', async () => {
        workspace({ app_connections: [inTeams()] })
        await removeCoworkerFromTeams('c1')
        expect(tables.app_connections[0]).toMatchObject({ status: 'deleted', provider_credentials: null })
    })

    it('stops the coworker even once the sign-in ran out, and keeps what the daily task has left to do', async () => {
        workspace({ workspace_apps: [{ ...SIGNED_IN(), provider_credentials: null }], app_connections: [inTeams()] })
        await removeCoworkerFromTeams('c1')
        expect(tables.app_connections[0].status).toBe('deleted')
        expect(microsoft.calls.filter(call => call.method === 'DELETE')).toHaveLength(2)
        expect(openBotSecrets(tables.app_connections[0].provider_credentials as string)?.catalogAppId).toBe('cat-1')
    })

    it('knows no account of another workspace', async () => {
        workspace({ app_connections: [{ ...inTeams(), workspace_id: 8 }] })
        await expect(removeCoworkerFromTeams('c1')).rejects.toThrow('accountNotFound')
    })
})

describe('disconnectTeams', () => {
    const second = () => ({ ...inTeams(), id: 'c2', status: 'connecting', provider_account_id: 'bot-tom', provider_credentials: sealBotSecrets({ tenantId: 'acme', objectId: 'obj-2', botName: 'rerun-c2', clientSecret: 's', catalogAppId: 'cat-2', version: 1 }) })

    it('takes every coworker off at Microsoft, then forgets the organization', async () => {
        workspace({ app_connections: [inTeams(), second()] })
        await disconnectTeams()
        for (const row of tables.app_connections) expect(row).toMatchObject({ status: 'deleted', provider_credentials: null })
        expect(microsoft.calls.filter(call => call.method === 'DELETE' && call.url.includes('/teamsApps/')).map(call => call.token)).toEqual(['admin-token', 'admin-token'])
        expect(tables.workspace_apps[0]).toMatchObject({ provider_team_id: null, provider_team_name: null, provider_credentials: null })
        expect(await getTeamsSetup()).toMatchObject({ status: 'new', organization: null })
        expect(reportWorkspaceEvent).toHaveBeenCalledWith(expect.anything(), 7, 'app_teams_signed_out', { coworkers: 2 })
    })

    it('stops the coworkers and forgets the organization once the sign-in ran out too', async () => {
        workspace({ workspace_apps: [{ ...SIGNED_IN(), provider_credentials: null }], app_connections: [inTeams()] })
        await disconnectTeams()
        expect(tables.app_connections[0].status).toBe('deleted')
        expect(await getTeamsSetup()).toMatchObject({ status: 'new', organization: null })
    })

    it('keeps the sign-in when a coworker could not be taken out, so it can be asked again', async () => {
        workspace({ app_connections: [inTeams()] })
        vi.mocked(unbindConnection).mockRejectedValueOnce(new Error('down'))
        await expect(disconnectTeams()).rejects.toThrow('down')
        expect(await getTeamsSetup()).toMatchObject({ status: 'connected', organization: 'Acme' })
    })

    it('leaves the other workspaces as they were', async () => {
        workspace({ workspace_apps: [SIGNED_IN(), { ...SIGNED_IN(), workspace_id: 8 }], app_connections: [inTeams(), { ...second(), workspace_id: 8, status: 'connected' }] })
        await disconnectTeams()
        expect(tables.app_connections[1].status).toBe('connected')
        expect(tables.workspace_apps[1]).toMatchObject({ provider_team_id: 'acme' })
    })
})
