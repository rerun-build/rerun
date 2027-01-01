import { DEFAULT_ORGANIZATION_AI_DATA, DEFAULT_WORKSPACE_SETTINGS, RERUN_BRAND, RERUN_LEVELS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, CLIENT, EMAILS, HAVRE, NORDLYS, organizationWorld, OWNER, RIVAL, RIVAL_CLIENT, RIVAL_WORKSPACE, STRANGER, type OrganizationWorld } from '@/ee/test/organization-world'
import type { AiModelsPage } from '@/ee/services/organization-ai-profiles.service'
import { writeMethodOf } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ enabled: true, getSessionIdentity: vi.fn(), getAuthUser: vi.fn(), machine: vi.fn(async () => {}) }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: mocks.getSessionIdentity, getAuthUser: mocks.getAuthUser, getServerSession: vi.fn(), getSessionWorkspace: vi.fn() }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => RERUN_BRAND }))
vi.mock('@rerun/cloud/organizations', () => ({ get ORGANIZATIONS_ENABLED() { return mocks.enabled } }))
vi.mock('@rerun/cloud/organizations.server', () => ({
    organizationBrandOfWorkspace: async () => null,
    archiveOrganizationMachine: mocks.machine,
    restoreOrganizationMachine: mocks.machine,
    restartOrganizationMachine: mocks.machine,
    readOrganizationMachine: async () => null,
    readOrganizationMachines: async () => new Map(),
}))
vi.mock('@rerun/cloud/engines', async importOriginal => ({ ...(await importOriginal<object>()), readMachine: async () => null, readMachineSaturation: async () => null }))
vi.mock('@rerun/cloud/account', () => ({ destroyWorkspaceMachine: mocks.machine, subscriptionStillCharges: async () => false }))
vi.mock('@rerun/cloud/illustrations', () => ({ ILLUSTRATION_ENTRIES: [] }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: false, sendWorkspaceInviteEmail: vi.fn(async () => ({ ok: true, id: null })), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn(async () => 'https://app.test/og') }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationTeamInviteEmail: vi.fn(async () => ({ ok: true, id: null })) }))
vi.mock('@/lib/workspace/read-logo', () => ({ readWorkspaceLogo: async () => ({ ok: true }) }))
vi.mock('@/lib/apps/lifecycle', () => ({ syncWorkspaceAppsSafely: vi.fn(async () => {}) }))
vi.mock('@/ee/lib/billing/stop-billing', () => ({ stopBilling: async () => null }))
vi.mock('@/trigger/sync-agent-activation', () => ({ requestAgentActivationSync: vi.fn(async () => {}) }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))
vi.mock('next/headers', () => import('@/test/request'))
vi.mock('@/lib/i18n/request-locale', () => ({ requestLocale: async () => 'en', requestTimeZone: async () => undefined }))

// Some sit in a file of their own, under the same guards.
const actions = { ...(await import('./organization.actions')), ...(await import('./organization-replays.actions')), ...(await import('./organization-ai-data.actions')), ...(await import('./organization-team.actions')), ...(await import('./organization-webhooks.actions')), ...(await import('./organization-access.actions')), ...(await import('./organization-ai-profiles.actions')), ...(await import('./organization-roles.actions')) }
const { stripe } = await import('@/ee/lib/billing/stripe')

type ActionName = keyof typeof actions
type Call = (workspaceId: number, person: string, invitation: string) => unknown[]

const REQUEST = '00000000-0000-4000-8000-0000000f0001'
const WORKSPACE_INVITE = '00000000-0000-4000-8000-0000000c0001'
const TEAM_INVITE = '00000000-0000-4000-8000-0000000c0002'
const PROFILE = '00000000-0000-4000-8000-0000000d0001'
const ROLE = '00000000-0000-4000-8000-0000000d0002'

function form(): FormData {
    const data = new FormData()
    data.append('name', 'Renamed')
    data.append('adminEmail', 'hank@globex.test')
    return data
}

// One picture of the Brand page, as the browser sends it.
function imageForm(): FormData {
    const data = new FormData()
    data.append('folder', 'library')
    data.append('image', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'coworker.png', { type: 'image/png' }))
    return data
}

// Every action of the console, what it takes and what it asks of the caller. An action missing here
// fails the first test: it must say where it stands before it ships.
const CONSOLE: Record<string, { args: Call; reads?: true; min: 'admin' | 'owner'; workspace: boolean }> = {
    loadOrganizationOverviewAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    listOrganizationChangelogAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    loadOrganizationWorkspaceAction: { args: id => [id], reads: true, min: 'admin', workspace: true },
    archiveOrganizationWorkspaceAction: { args: id => [id], min: 'admin', workspace: true },
    restoreOrganizationWorkspaceAction: { args: id => [id], min: 'admin', workspace: true },
    restartOrganizationWorkspaceAction: { args: id => [id], min: 'admin', workspace: true },
    deleteOrganizationWorkspaceAction: { args: id => [id], min: 'admin', workspace: true },
    openOrganizationWorkspaceAction: { args: id => [id], min: 'admin', workspace: true },
    listOrganizationWorkspaceMembersAction: { args: id => [id], reads: true, min: 'admin', workspace: true },
    inviteOrganizationWorkspaceMemberAction: { args: id => [id, 'new@acme.test', 'member'], min: 'admin', workspace: true },
    resendOrganizationWorkspaceInvitationAction: { args: (id, _person, invitation) => [id, invitation], min: 'admin', workspace: true },
    readOrganizationWorkspaceInvitationUrlAction: { args: (id, _person, invitation) => [id, invitation], min: 'admin', workspace: true },
    revokeOrganizationWorkspaceInvitationAction: { args: (id, _person, invitation) => [id, invitation], min: 'admin', workspace: true },
    removeOrganizationWorkspaceMemberAction: { args: (id, person) => [id, person], min: 'admin', workspace: true },
    setOrganizationWorkspaceMemberRoleAction: { args: (id, person) => [id, person, 'member'], min: 'admin', workspace: true },
    loadOrganizationCreditAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    allocateOrganizationCreditAction: { args: id => [{ workspaceId: id, credits: 10, requestId: REQUEST }], min: 'admin', workspace: true },
    takeBackOrganizationCreditAction: { args: id => [{ workspaceId: id, credits: 10, requestId: REQUEST }], min: 'admin', workspace: true },
    // Its workspace is optional, where the page it comes back to: see its own tests.
    buyOrganizationCreditAction: { args: () => [{ dollars: 100 }], min: 'admin', workspace: false },
    // Answers while suspended: the payment has gone through, the credit it paid for has to land.
    confirmOrganizationCreditCheckoutAction: { args: () => ['cs_paid'], reads: true, min: 'admin', workspace: false },
    listOrganizationTeamAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    inviteOrganizationTeamMemberAction: { args: () => ['new@nordlys.test', 'admin'], min: 'owner', workspace: false },
    resendOrganizationTeamInvitationAction: { args: (_id, _person, invitation) => [invitation], min: 'owner', workspace: false },
    revokeOrganizationTeamInvitationAction: { args: (_id, _person, invitation) => [invitation], min: 'owner', workspace: false },
    setOrganizationTeamRoleAction: { args: (_id, person) => [person, 'owner'], min: 'owner', workspace: false },
    removeOrganizationTeamMemberAction: { args: (_id, person) => [person], min: 'owner', workspace: false },
    loadOrganizationBrandAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    updateOrganizationBrandAction: { args: () => [form()], min: 'owner', workspace: false },
    uploadOrganizationCoworkerImageAction: { args: () => [imageForm()], min: 'owner', workspace: false },
    saveOrganizationThemeAction: { args: () => [form()], min: 'owner', workspace: false },
    listOrganizationDomainsAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    addOrganizationDomainAction: { args: () => ['app.acme.com'], min: 'owner', workspace: false },
    addOrganizationPagesDomainAction: { args: () => ['pages.acme.com'], min: 'owner', workspace: false },
    checkOrganizationDomainAction: { args: (_id, _person, invitation) => [invitation], min: 'owner', workspace: false },
    removeOrganizationDomainAction: { args: (_id, _person, invitation) => [invitation], min: 'owner', workspace: false },
    setOrganizationEmailDomainAction: { args: () => ['mail.acme.com'], min: 'owner', workspace: false },
    checkOrganizationEmailDomainAction: { args: () => [], min: 'owner', workspace: false },
    removeOrganizationEmailDomainAction: { args: () => [], min: 'owner', workspace: false },
    createOrganizationApiKeyAction: { args: () => [{ name: 'CI', access: 'write', expiresInDays: null }], min: 'owner', workspace: false },
    revokeOrganizationApiKeyAction: { args: (_id, _person, invitation) => [invitation], min: 'owner', workspace: false },
    createOrganizationWebhookAction: { args: () => [{ name: 'CRM', url: 'https://hooks.example.com/rerun', events: ['run.failed'] }], min: 'owner', workspace: false },
    deleteOrganizationWebhookAction: { args: (_id, _person, invitation) => [invitation], min: 'owner', workspace: false },
    listAccessProfilesAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    createAccessProfileAction: { args: () => [{ name: 'Clinics', settings: DEFAULT_WORKSPACE_SETTINGS }], min: 'admin', workspace: false },
    updateAccessProfileAction: { args: () => [PROFILE, { name: 'Clinics' }], min: 'admin', workspace: false },
    deleteAccessProfileAction: { args: () => [PROFILE], min: 'admin', workspace: false },
    // Its profile is looked up before its workspaces: see its own tests.
    assignAccessProfileAction: { args: id => [PROFILE, [id]], min: 'admin', workspace: false },
    listOrganizationRolesAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    createOrganizationRoleAction: { args: () => [{ name: 'Reviewer', permissions: ['brain.read'], reach: { kind: 'all' } }], min: 'admin', workspace: false },
    updateOrganizationRoleAction: { args: () => [ROLE, { name: 'Reviewer', permissions: [], reach: { kind: 'all' } }], min: 'admin', workspace: false },
    deleteOrganizationRoleAction: { args: () => [ROLE], min: 'admin', workspace: false },
    giveOrganizationRoleAction: { args: (id, person) => [id, person, ROLE], min: 'admin', workspace: true },
    resetOrganizationPersonRoleAction: { args: (id, person) => [id, person], min: 'admin', workspace: true },
    saveWorkspaceAccessAction: { args: id => [id, null], min: 'admin', workspace: true },
    loadOrganizationAiDataAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    saveOrganizationAiDataAction: { args: () => [DEFAULT_ORGANIZATION_AI_DATA], min: 'owner', workspace: false },
    saveWorkspaceAiDataAction: { args: id => [id, null], min: 'admin', workspace: true },
    loadAiModelsAction: { args: () => [], reads: true, min: 'admin', workspace: false },
    createAiProfileAction: { args: () => [{ name: 'Clinics', levels: RERUN_LEVELS }], min: 'owner', workspace: false },
    updateAiProfileAction: { args: () => [PROFILE, { name: 'Clinics' }], min: 'owner', workspace: false },
    deleteAiProfileAction: { args: () => [PROFILE], min: 'owner', workspace: false },
    // Its profile is looked up before its workspaces: see its own tests.
    assignAiProfileAction: { args: id => [PROFILE, [id]], min: 'owner', workspace: false },
    createModelKeyAction: { args: () => [{ name: 'Main', key: 'sk-or-v1-0123456789' }], min: 'owner', workspace: false },
    updateModelKeyAction: { args: () => [PROFILE, { name: 'Main' }], min: 'owner', workspace: false },
    deleteModelKeyAction: { args: () => [PROFILE], min: 'owner', workspace: false },
    saveOrganizationModelsAction: { args: () => [{ monthlyCapUsd: 50 }], min: 'owner', workspace: false },
    saveWorkspaceModelsAction: { args: id => [id, { settings: null }], min: 'owner', workspace: true },
    saveWorkspaceProAppsAction: { args: id => [id, { whatsapp: 0, linkedin: 0 }, REQUEST], min: 'owner', workspace: true },
    saveWorkspaceReplaysAction: { args: id => [id, false], min: 'admin', workspace: true },
}
// Open to whoever holds the link, and to the person it was sent to.
const BY_INVITATION = ['loadOrganizationInvitationAction', 'acceptOrganizationInvitationAction']

const names = Object.keys(CONSOLE)
// Act on the caller's own organization, whatever they are given.
const ON_ITSELF = ['inviteOrganizationTeamMemberAction', 'updateOrganizationBrandAction', 'uploadOrganizationCoworkerImageAction', 'saveOrganizationThemeAction', 'addOrganizationDomainAction', 'addOrganizationPagesDomainAction', 'setOrganizationEmailDomainAction', 'checkOrganizationEmailDomainAction', 'removeOrganizationEmailDomainAction', 'createOrganizationApiKeyAction', 'createOrganizationWebhookAction', 'saveOrganizationModelsAction', 'createAiProfileAction', 'createModelKeyAction', 'saveOrganizationAiDataAction', 'saveWorkspaceModelsAction', 'saveWorkspaceProAppsAction']
const writes = names.filter(name => !CONSOLE[name].reads)
const onWorkspaces = names.filter(name => CONSOLE[name].workspace)
const ownerOnly = names.filter(name => CONSOLE[name].min === 'owner')

let world: OrganizationWorld

const run = (name: string, args: unknown[]) => (actions[name as ActionName] as (...args: unknown[]) => Promise<{ ok: boolean; code?: string }>)(...args)
const signedIn = (id: string | null) => mocks.getSessionIdentity.mockResolvedValue(id ? { id, email: EMAILS[id], is_anonymous: false, user_metadata: {}, app_metadata: {} } : null)
const written = () => world.chains.filter(chain => writeMethodOf(chain) || chain[0].table.startsWith('rpc:grant')).map(chain => chain[0].table)
const snapshot = () => JSON.stringify(world.tables)

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.enabled = true
    world = organizationWorld({
        organization_credit_movements: [
            { id: 'm1', organization_id: NORDLYS, seq: 1, kind: 'purchase', micros: 10_000_000, balance_after: 10_000_000, request_id: 'seed-1' },
            { id: 'm2', organization_id: HAVRE, seq: 1, kind: 'purchase', micros: 10_000_000, balance_after: 10_000_000, request_id: 'seed-2' },
        ],
        workspace_invitations: [{ id: WORKSPACE_INVITE, workspace_id: RIVAL_WORKSPACE, email: 'x@rival.test', status: 'pending', role: 'member', box_scope: 'all', token: 'ws-tok', created_at: '1' }],
        organization_domains: [{ id: TEAM_INVITE, organization_id: HAVRE, kind: 'app', hostname: 'app.havre.test', status: 'active', verification_token: 'verify-x', problem: null, failing_since: null, verified_at: '1', last_checked_at: null, created_at: '1' }],
        webhook_endpoints: [{ id: TEAM_INVITE, organization_id: HAVRE, workspace_id: null, name: 'CRM', url: 'https://hooks.havre.test', events: ['run.failed'], enabled: true, created_at: '1' }],
        organization_invitations: [{ id: TEAM_INVITE, organization_id: HAVRE, email: 'x@havre.test', status: 'pending', role: 'admin', token: 'team-tok', expires_at: new Date(Date.now() + 3_600_000).toISOString(), created_at: '1' }],
    })
    Object.assign(world.rows('workspaces').find(row => row.id === RIVAL_WORKSPACE)!, { rerun_topup_micros: 5_000_000 })
    withServiceRole(world)
    signedIn(OWNER)
    process.env.STRIPE_PRICE_CREDIT_ONCE = 'price_credit'
    vi.mocked(stripe.prices.retrieve).mockResolvedValue({ product: 'prod_credit' } as never)
    vi.mocked(stripe.customers.create).mockResolvedValue({ id: 'cus_org' } as never)
    vi.mocked(stripe.checkout.sessions.create).mockResolvedValue({ url: 'https://checkout.stripe.test/cs_paid' } as never)
    vi.mocked(stripe.checkout.sessions.retrieve).mockResolvedValue({
        id: 'cs_paid',
        payment_status: 'paid',
        payment_intent: 'pi_paid',
        amount_subtotal: 10_000,
        metadata: { kind: 'organization_credit_purchase', organization_id: NORDLYS, user_id: OWNER, dollars: '100' },
    } as never)
    vi.mocked(stripe.paymentIntents.retrieve).mockResolvedValue({ id: 'pi_paid', payment_method: null } as never)
})

it('covers every action the console exports', () => {
    expect(Object.keys(actions).sort()).toEqual([...names, ...BY_INVITATION].sort())
})

describe('another organization', () => {
    it.each(onWorkspaces)('%s answers its workspace like one that does not exist, and changes nothing', async name => {
        const before = snapshot()
        const theirs = await run(name, CONSOLE[name].args(RIVAL_WORKSPACE, RIVAL_CLIENT, WORKSPACE_INVITE))
        const nobodys = await run(name, CONSOLE[name].args(987_654, RIVAL_CLIENT, WORKSPACE_INVITE))
        expect(theirs).toMatchObject({ ok: false, code: 'workspaceNotFound' })
        expect(theirs).toEqual(nobodys)
        expect(snapshot()).toBe(before)
        expect(mocks.machine).not.toHaveBeenCalled()
    })

    it.each(ownerOnly.filter(name => !ON_ITSELF.includes(name)))('%s does not reach what is its', async name => {
        // The first read of the models writes the first profile of the organization.
        await run('loadAiModelsAction', [])
        const before = snapshot()
        const answer = await run(name, CONSOLE[name].args(CLIENT, RIVAL, TEAM_INVITE))
        expect(answer.ok).toBe(false)
        expect(['teamMemberNotFound', 'invitationNotFound', 'domainNotFound', 'keyNotFound', 'webhookNotFound', 'aiProfileNotFound', 'organizationModelKeyNotFound']).toContain(answer.code)
        expect(snapshot()).toBe(before)
    })

    it('does not lend its invitations or its members to a workspace of ours', async () => {
        const before = snapshot()
        expect(await run('revokeOrganizationWorkspaceInvitationAction', [CLIENT, WORKSPACE_INVITE])).toMatchObject({ ok: false, code: 'invitationNotFound' })
        expect(await run('removeOrganizationWorkspaceMemberAction', [CLIENT, RIVAL_CLIENT])).toMatchObject({ ok: false, code: 'userNotMember' })
        expect(await run('setOrganizationWorkspaceMemberRoleAction', [CLIENT, RIVAL_CLIENT, 'member'])).toMatchObject({ ok: false, code: 'userNotMember' })
        expect(snapshot()).toBe(before)
    })

    it('shows nothing of itself in a list', async () => {
        for (const name of ['loadOrganizationOverviewAction', 'loadOrganizationCreditAction', 'listOrganizationTeamAction', 'loadOrganizationBrandAction', 'listOrganizationDomainsAction', 'listAccessProfilesAction', 'listOrganizationRolesAction', 'loadAiModelsAction']) expect(JSON.stringify(await run(name, []))).not.toMatch(/Rival|havre|Havre/)
    })
})

describe('who may call', () => {
    it.each(names)('%s refuses a stranger, a client and a visitor', async name => {
        const before = snapshot()
        for (const id of [STRANGER, RIVAL_CLIENT]) {
            signedIn(id)
            expect(await run(name, CONSOLE[name].args(CLIENT, ADMIN, TEAM_INVITE))).toMatchObject({ ok: false, code: 'notAuthorized' })
        }
        signedIn(null)
        expect(await run(name, CONSOLE[name].args(CLIENT, ADMIN, TEAM_INVITE))).toMatchObject({ ok: false, code: 'notAuthenticated' })
        expect(snapshot()).toBe(before)
    })

    it.each(names)('%s refuses everyone on an install without organizations', async name => {
        mocks.enabled = false
        expect(await run(name, CONSOLE[name].args(CLIENT, ADMIN, TEAM_INVITE))).toMatchObject({ ok: false, code: 'notAuthorized' })
    })

    it.each(ownerOnly)('%s refuses an admin', async name => {
        signedIn(ADMIN)
        const before = snapshot()
        expect(await run(name, CONSOLE[name].args(CLIENT, OWNER, TEAM_INVITE))).toMatchObject({ ok: false, code: 'organizationOwnerOnly' })
        expect(snapshot()).toBe(before)
    })

    it.each(names.filter(name => !ownerOnly.includes(name)))('%s is an admin’s to call', async name => {
        signedIn(ADMIN)
        const answer = await run(name, CONSOLE[name].args(CLIENT, ADMIN, TEAM_INVITE))
        expect(['notAuthorized', 'organizationOwnerOnly', 'notAuthenticated']).not.toContain(answer.code)
    })
})

describe('a suspended organization', () => {
    beforeEach(() => {
        world.rows('organizations')[0].status = 'suspended'
    })

    // Its keys still read: taking one away is the one change left to its owner.
    const STILL_OPEN = ['revokeOrganizationApiKeyAction']

    it.each(writes.filter(name => !STILL_OPEN.includes(name)))('%s is refused', async name => {
        const before = snapshot()
        expect(await run(name, CONSOLE[name].args(CLIENT, ADMIN, TEAM_INVITE))).toMatchObject({ ok: false, code: 'organizationSuspended' })
        expect(snapshot()).toBe(before)
        expect(written()).toEqual([])
    })

    it('still lets an owner revoke an API key, and no one else', async () => {
        world.rows('organization_api_keys').push({ id: TEAM_INVITE, organization_id: NORDLYS, name: 'CI', key_prefix: 'rko_abc', key_hash: 'hash', access: 'read', created_by: OWNER, created_at: '1', expires_at: null, revoked_at: null, last_used_at: null })
        signedIn(ADMIN)
        expect(await run('revokeOrganizationApiKeyAction', [TEAM_INVITE])).toMatchObject({ ok: false, code: 'organizationOwnerOnly' })
        signedIn(OWNER)
        expect(await run('revokeOrganizationApiKeyAction', [TEAM_INVITE])).toMatchObject({ ok: true })
        expect(world.rows('organization_api_keys')[0].revoked_at).toEqual(expect.any(String))
    })

    it.each(names.filter(name => CONSOLE[name].reads))('%s still answers', async name => {
        expect(await run(name, CONSOLE[name].args(CLIENT, ADMIN, TEAM_INVITE))).toMatchObject({ ok: true })
    })
})

describe('what the browser sends', () => {
    const NOT_IDS = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '20', null, undefined, {}, [CLIENT], 2 ** 60]

    it.each(onWorkspaces)('%s refuses anything that is not a workspace id', async name => {
        const before = snapshot()
        for (const bad of NOT_IDS) expect(await run(name, CONSOLE[name].args(bad as number, ADMIN, TEAM_INVITE))).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(snapshot()).toBe(before)
    })

    it.each(['allocateOrganizationCreditAction', 'takeBackOrganizationCreditAction'])('%s refuses anything that is not a whole, positive amount, or a request id', async name => {
        for (const credits of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '10', null, 10_000_001]) expect(await run(name, [{ workspaceId: CLIENT, credits, requestId: REQUEST }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        for (const requestId of ['', 'x', null, 7]) expect(await run(name, [{ workspaceId: CLIENT, credits: 5, requestId }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(world.rows('organization_credit_movements')).toHaveLength(2)
    })

    it('refuses an amount to buy that is not whole dollars between the bounds', async () => {
        for (const dollars of [0, 19, 20.5, 10_001, Number.NaN, '100', null]) expect(await run('buyOrganizationCreditAction', [{ dollars }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(stripe.checkout.sessions.create).not.toHaveBeenCalled()
        expect(await run('buyOrganizationCreditAction', [{ dollars: 20 }])).toMatchObject({ ok: true, url: 'https://checkout.stripe.test/cs_paid' })
    })

    it('comes back from buying only to a workspace of its own', async () => {
        for (const workspaceId of [0, -1, 1.5, '20', null, 2 ** 60]) expect(await run('buyOrganizationCreditAction', [{ dollars: 100, workspaceId }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(await run('buyOrganizationCreditAction', [{ dollars: 100, workspaceId: RIVAL_WORKSPACE }])).toMatchObject({ ok: false, code: 'workspaceNotFound' })
        expect(stripe.checkout.sessions.create).not.toHaveBeenCalled()
        expect(await run('buyOrganizationCreditAction', [{ dollars: 100, workspaceId: CLIENT }])).toMatchObject({ ok: true })
    })

    it('refuses a role that is not one', async () => {
        expect(await run('inviteOrganizationTeamMemberAction', ['new@nordlys.test', 'root'])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(await run('setOrganizationTeamRoleAction', [ADMIN, 'root'])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(await run('setOrganizationWorkspaceMemberRoleAction', [CLIENT, ADMIN, 'owner'])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(await run('inviteOrganizationWorkspaceMemberAction', [CLIENT, 'new@acme.test', 'owner'])).toMatchObject({ ok: false, code: 'invalidRequest' })
    })

    it('is answered one of our own words, never a database’s', async () => {
        world = organizationWorld({}, table => (table === 'workspaces' ? { error: { message: 'relation "workspaces" is on fire' } } : undefined))
        withServiceRole(world)
        const answer = await run('archiveOrganizationWorkspaceAction', [CLIENT])
        expect(answer).toMatchObject({ ok: false, code: 'generic' })
        expect(JSON.stringify(answer)).not.toContain('fire')
    })
})

describe('the members of a client', () => {
    it('are invited as admins, and a pending invitation takes its new role', async () => {
        await run('inviteOrganizationWorkspaceMemberAction', [CLIENT, 'boss@acme.test', 'member'])
        await run('inviteOrganizationWorkspaceMemberAction', [CLIENT, 'boss@acme.test', 'admin'])
        expect(world.rows('workspace_invitations').filter(row => row.workspace_id === CLIENT)).toEqual([expect.objectContaining({ email: 'boss@acme.test', role: 'admin', status: 'pending' })])
    })

    it('keep an admin, and leave with an account that outlives the workspace', async () => {
        const [boss] = world.rows('workspace_members').filter(row => row.workspace_id === CLIENT)
        expect(await run('removeOrganizationWorkspaceMemberAction', [CLIENT, boss.user_id])).toMatchObject({ ok: false, code: 'needsAdmin' })
        world.rows('workspace_members').push({ ...boss, user_id: ADMIN, created_at: '2026-11-09' })

        expect(await run('removeOrganizationWorkspaceMemberAction', [CLIENT, boss.user_id])).toEqual({ ok: true })
        const home = world.rows('users').find(row => row.id === boss.user_id)!.workspace_id
        expect(home).not.toBe(CLIENT)
        expect(world.rows('workspace_members').some(row => row.user_id === boss.user_id && row.workspace_id === home)).toBe(true)
    })
})

describe('an invitation to the team', () => {
    it('is shown to whoever holds the link', async () => {
        await expect(actions.loadOrganizationInvitationAction('team-tok')).resolves.toMatchObject({ status: 'signedOut', email: 'x@havre.test', organizationName: 'Havre' })
        await expect(actions.loadOrganizationInvitationAction('')).resolves.toEqual({ status: 'notFound' })
        await expect(actions.loadOrganizationInvitationAction({ $ne: '' } as never)).resolves.toEqual({ status: 'notFound' })
    })

    it('asks a visitor to sign in, and refuses someone else', async () => {
        mocks.getAuthUser.mockResolvedValue(null)
        await expect(actions.acceptOrganizationInvitationAction('team-tok')).resolves.toMatchObject({ ok: false, code: 'signInToAcceptInvitation' })
        mocks.getAuthUser.mockResolvedValue({ id: STRANGER, email: EMAILS[STRANGER], identities: [] })
        await expect(actions.acceptOrganizationInvitationAction('team-tok')).resolves.toMatchObject({ ok: false, code: 'invitationForEmail' })
        mocks.getAuthUser.mockResolvedValue({ id: STRANGER, email: 'x@havre.test', identities: [] })
        await expect(actions.acceptOrganizationInvitationAction('team-tok')).resolves.toEqual({ ok: true, organizationId: HAVRE })
    })
})

describe('an access profile', () => {
    const profileId = async () => ((await run('listAccessProfilesAction', [])) as unknown as { profiles: { id: string }[] }).profiles[0].id

    it('is given to workspaces of its own organization alone', async () => {
        const id = await profileId()
        const before = snapshot()
        expect(await run('assignAccessProfileAction', [id, [CLIENT, RIVAL_WORKSPACE]])).toMatchObject({ ok: false, code: 'workspaceNotFound' })
        for (const bad of [[], [0], ['20'], CLIENT, null]) expect(await run('assignAccessProfileAction', [id, bad])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(snapshot()).toBe(before)
        expect(await run('assignAccessProfileAction', [id, [CLIENT]])).toMatchObject({ ok: true })
    })

    it('takes a name and whole settings, nothing less', async () => {
        const id = await profileId()
        for (const name of ['', '   ', 'x'.repeat(41), null]) expect(await run('createAccessProfileAction', [{ name, settings: DEFAULT_WORKSPACE_SETTINGS }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        for (const settings of [{}, { features: {} }, { features: { ...DEFAULT_WORKSPACE_SETTINGS.features, brain: 'yes' } }]) expect(await run('updateAccessProfileAction', [id, { settings }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(await run('updateAccessProfileAction', [id, { isDefault: false }])).toMatchObject({ ok: false, code: 'invalidRequest' })
    })
})

describe('a key', () => {
    const KEY = { name: 'Agent setup', access: 'write', expiresInDays: 7 }

    it('says where it was made, and never claims an AI app signed in', async () => {
        expect(await run('createOrganizationApiKeyAction', [KEY])).toMatchObject({ ok: true })
        expect(await run('createOrganizationApiKeyAction', [KEY, 'agent_setup'])).toMatchObject({ ok: true })
        expect(await run('createOrganizationApiKeyAction', [KEY, 'mcp'])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(world.rows('organization_api_keys').map(row => row.origin)).toEqual(['console', 'agent_setup'])
    })
})

describe("the console's What's new", () => {
    const entry = (slug: string, audience: string, published_at: string | null, level = 'highlight') => ({
        id: slug,
        slug,
        title: slug,
        body_md: 'Body.',
        image_url: null,
        image_dark_url: null,
        dialog_image_url: null,
        dialog_image_dark_url: null,
        image_alt: null,
        audience,
        level,
        published_at,
    })

    it('reads the announcements meant for organizations, never the app’s, a draft nor a fix, with the console’s own cursor', async () => {
        const seen = '2026-12-01T00:00:00.000Z'
        // Read in the app after every entry here: the console keeps its own cursor.
        Object.assign(world.rows('users').find(row => row.id === ADMIN)!, { signed_up_at: seen, changelog_seen_at: '2026-12-10T00:00:00.000Z', organization_changelog_seen_at: seen })
        world.rows('changelog_entries').push(
            entry('for-the-app', 'rerun', '2026-12-04T00:00:00.000Z'),
            entry('for-agencies', 'white_label', '2026-12-03T00:00:00.000Z'),
            entry('for-everyone', 'both', '2026-12-02T00:00:00.000Z'),
            entry('a-draft', 'white_label', null),
            entry('a-fix', 'both', '2026-12-03T12:00:00.000Z', 'fix'),
        )
        signedIn(ADMIN)

        const answer = await run('listOrganizationChangelogAction', [])

        expect(answer).toMatchObject({ ok: true, seenAt: seen, side: 'console' })
        expect((answer as unknown as { entries: { slug: string; unread: boolean }[] }).entries.map(({ slug, unread }) => [slug, unread])).toEqual([
            ['for-agencies', true],
            ['for-everyone', true],
        ])
    })
})

describe('an AI profile', () => {
    const page = async () => (await run('loadAiModelsAction', [])) as unknown as AiModelsPage

    it('is given to workspaces of its own organization alone', async () => {
        const [{ id }] = (await page()).profiles
        const before = snapshot()
        expect(await run('assignAiProfileAction', [id, [CLIENT, RIVAL_WORKSPACE]])).toMatchObject({ ok: false, code: 'workspaceNotFound' })
        for (const bad of [[], [0], ['20'], CLIENT, null]) expect(await run('assignAiProfileAction', [id, bad])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(snapshot()).toBe(before)
        expect(await run('assignAiProfileAction', [id, [CLIENT]])).toMatchObject({ ok: true })
    })

    it('takes a name and at least one level', async () => {
        const [{ id }] = (await page()).profiles
        for (const name of ['', '   ', 'x'.repeat(41), null]) expect(await run('createAiProfileAction', [{ name, levels: RERUN_LEVELS }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        for (const levels of [[], [{}], [{ ...RERUN_LEVELS[0], keyId: 'main' }], [{ ...RERUN_LEVELS[0], model: 'no vendor' }]]) expect(await run('updateAiProfileAction', [id, { levels }])).toMatchObject({ ok: false, code: 'invalidRequest' })
        expect(await run('updateAiProfileAction', [id, { isDefault: false }])).toMatchObject({ ok: false, code: 'invalidRequest' })
    })

    it('is what its organization already ran on, and never carries a key in clear', async () => {
        const read = await page()
        expect(read.profiles).toEqual([expect.objectContaining({ isDefault: true, levels: RERUN_LEVELS })])
        expect(read.profiles[0].workspaceIds).toContain(CLIENT)
        expect(JSON.stringify(read)).not.toMatch(/sealed/)
    })
})
