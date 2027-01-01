import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AGENCY_HOME, CLIENT, memberRow, NORDLYS, organizationContext, organizationTables, organizationWorld, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { FULL_ACCESS, type OrganizationApi, type OrganizationOperationName } from '@rerun/contracts'
import { ZodError, type z } from 'zod'
import type { OrganizationApiCall } from './handlers'
import type { WorkspaceRegion } from '@rerun/cloud/engines'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ fetchLogo: vi.fn(), icons: [] as (File | null)[], applyMachineSize: vi.fn<(workspaceId: number) => Promise<void>>(async () => {}), startSetup: vi.fn(async () => {}), recordAudit: vi.fn(async () => {}), auditCalls: [] as unknown[], regions: vi.fn(async () => [] as WorkspaceRegion[]) }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn(), getSessionWorkspace: vi.fn() }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))
vi.mock('@rerun/cloud/organizations.server', () => ({
    organizationBrandOfWorkspace: async () => null,
    archiveOrganizationMachine: vi.fn(async () => {}),
    restoreOrganizationMachine: vi.fn(async () => {}),
    restartOrganizationMachine: vi.fn(async () => {}),
    readOrganizationMachine: async () => null,
    readOrganizationMachines: async () => new Map(),
}))
vi.mock('@rerun/cloud/engines', async importOriginal => ({ ...(await importOriginal<object>()), readMachine: async () => null, readMachineSaturation: async () => null, applyMachineSize: mocks.applyMachineSize, listWorkspaceRegions: mocks.regions, readWorkspaceRegion: async () => null }))
vi.mock('@rerun/cloud/account', () => ({ destroyWorkspaceMachine: vi.fn(async () => {}), subscriptionStillCharges: async () => false }))
vi.mock('@rerun/cloud/illustrations', () => ({ ILLUSTRATION_ENTRIES: [] }))
vi.mock('@/app/api/_services/email.service', () => ({ sendOrganizationTeamInviteEmail: vi.fn(async () => ({ ok: true, id: null })) }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: true, sendWorkspaceInviteEmail: vi.fn(async () => ({ ok: true, id: null })), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn(async () => 'https://app.test/og') }))
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: vi.fn(async () => {}) }))
vi.mock('@/lib/workspace/read-logo', () => ({ readWorkspaceLogo: async () => ({ ok: true }) }))
vi.mock('@/lib/workspace/fetch-logo', async importOriginal => ({ ...(await importOriginal<object>()), fetchLogoBytes: mocks.fetchLogo }))
vi.mock('@/ee/services/organization-settings.service', async importOriginal => {
    const original = await importOriginal<typeof import('@/ee/services/organization-settings.service')>()
    // Storage is not part of the fake world: the icon is caught on its way in, the fields still written.
    return { ...original, saveOrganizationBrand: vi.fn((ctx: never, fields: never, icon: File | null) => (mocks.icons.push(icon), original.saveOrganizationBrand(ctx, fields))) }
})
vi.mock('@/lib/apps/lifecycle', () => ({ syncWorkspaceAppsSafely: vi.fn(async () => {}) }))
vi.mock('@/ee/lib/billing/stop-billing', () => ({ stopBilling: async () => null }))
vi.mock('@/trigger/sync-agent-activation', () => ({ requestAgentActivationSync: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/mcp-account.service', () => ({ dispatchAccountTool: vi.fn() }))
vi.mock('./setup', async importOriginal => ({ ...(await importOriginal<object>()), startWorkspaceSetup: mocks.startSetup }))
vi.mock('@/app/api/_services/audit.service', () => ({
    recordAudit: mocks.recordAudit,
    withAuditCall: (call: unknown, run: () => Promise<unknown>) => {
        mocks.auditCalls.push(call)
        return run()
    },
}))

const { runOrganizationOperation } = await import('./dispatch')

let world: OrganizationWorld

function open(overrides: Parameters<typeof organizationWorld>[0] = {}) {
    world = organizationWorld(overrides)
    withServiceRole(world)
}

const call = (): OrganizationApiCall => ({ ctx: organizationContext(world), key: { id: 'key-1', access: 'write' } })
type Answer<N extends OrganizationOperationName> = OrganizationApi[N]['response'] extends z.ZodType ? z.output<OrganizationApi[N]['response']> : undefined
const run = <N extends OrganizationOperationName>(name: N, parts: { params?: Record<string, unknown>; query?: Record<string, unknown>; body?: unknown } = {}) =>
    runOrganizationOperation(call(), name, { params: {}, query: {}, body: undefined, ...parts }) as Promise<Answer<N>>

beforeEach(() => {
    vi.clearAllMocks()
    mocks.auditCalls.length = 0
    mocks.regions.mockResolvedValue([])
    open()
})

const CANADA: WorkspaceRegion = { id: 'ca', country: 'CA', city: 'Montréal', timeZone: 'America/Toronto', continent: 'northAmerica', available: true }

describe('listRegions', () => {
    it('lists every region with whether a machine is free there, and none on a self-hosted install', async () => {
        await expect(run('listRegions')).resolves.toEqual({ regions: [] })
        mocks.regions.mockResolvedValue([CANADA, { ...CANADA, id: 'us', country: 'US', available: false }])
        await expect(run('listRegions')).resolves.toEqual({
            regions: [
                { id: 'ca', country: 'CA', city: 'Montréal', timeZone: 'America/Toronto', available: true },
                { id: 'us', country: 'US', city: 'Montréal', timeZone: 'America/Toronto', available: false },
            ],
        })
    })
})

describe('createWorkspace', () => {
    const body = { name: 'Globex', externalId: 'crm-42', members: [{ email: 'hank@globex.test', role: 'admin', notify: false }], boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }] }

    it('answers the workspace, the link of each invitation, and starts its Boxes and coworkers', async () => {
        const created = await run('createWorkspace', { body })
        expect(created).toMatchObject({ replayed: false, creditMoved: true, workspace: { name: 'Globex', externalId: 'crm-42', status: 'active', machine: 'none', locale: 'en' } })
        expect(created.members).toEqual([{ email: 'hank@globex.test', inviteUrl: expect.stringContaining('/invite/') }])
        expect(mocks.startSetup).toHaveBeenCalledExactlyOnceWith(expect.anything(), created.workspace.id, { boxes: [{ name: 'Sales' }], coworkers: [{ name: 'Ada', box: 'Sales' }], templates: [] })
    })

    it('answers the same workspace again for the same external id, without inviting or setting up twice', async () => {
        const first = await run('createWorkspace', { body })
        const again = await run('createWorkspace', { body })
        expect(again).toMatchObject({ replayed: true, members: [], workspace: { id: first.workspace.id } })
        expect(mocks.startSetup).toHaveBeenCalledTimes(1)
        expect(world.rows('workspace_invitations')).toHaveLength(1)
        expect(world.rows('workspaces').filter(row => row.external_id === 'crm-42')).toHaveLength(1)
    })

    it('makes it in the region asked, and answers that region', async () => {
        mocks.regions.mockResolvedValue([CANADA])
        const created = await run('createWorkspace', { body: { name: 'Globex', region: 'ca' } })
        expect(created.workspace).toMatchObject({ region: 'ca' })
        await expect(run('getWorkspace', { params: { workspaceId: created.workspace.id } })).resolves.toMatchObject({ region: 'ca' })
    })

    it('refuses a region with no machine free, and one that does not exist, before making anything', async () => {
        mocks.regions.mockResolvedValue([{ ...CANADA, available: false }])
        await expect(run('createWorkspace', { body: { name: 'Globex', region: 'ca' } })).rejects.toMatchObject({ code: 'regionUnavailable' })
        await expect(run('createWorkspace', { body: { name: 'Globex', region: 'mars' } })).rejects.toMatchObject({ code: 'regionUnknown' })
        expect(world.rows('workspaces').filter(row => row.name === 'Globex')).toHaveLength(0)
    })

    it('starts nothing in the background for a workspace without Boxes nor coworkers', async () => {
        await run('createWorkspace', { body: { name: 'Globex' } })
        expect(mocks.startSetup).not.toHaveBeenCalled()
    })

    // A refusal after the creation would leave a workspace made, and its retry `replayed` without them.
    it('refuses models outside the catalogue before making anything', async () => {
        await expect(run('createWorkspace', { body: { name: 'Globex', models: { allowed: ['gone'], defaultModel: null, monthlyCapUsd: null } } })).rejects.toMatchObject({ code: 'workspaceModelsNoneAllowed' })
        expect(world.rows('workspaces').filter(row => row.name === 'Globex')).toHaveLength(0)
    })

    it('says when the starting credit could not move', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        await expect(run('createWorkspace', { body: { name: 'Globex', credits: 50 } })).resolves.toMatchObject({ creditMoved: false })
    })
})

describe('listWorkspaces', () => {
    beforeEach(() => open({ workspaces: [workspaceRow(AGENCY_HOME, { organization_id: null }), workspaceRow(CLIENT), workspaceRow(21, { external_id: 'crm-21' }), workspaceRow(22, { organization_archived_at: '2026-11-20T00:00:00.000Z' }), workspaceRow(RIVAL_WORKSPACE, { organization_id: '00000000-0000-4000-8000-0000000e0002' })] }))

    it('lists the workspaces of the organization a page at a time, oldest first', async () => {
        const first = await run('listWorkspaces', { query: { limit: '2' } })
        expect(first.data.map(workspace => workspace.id)).toEqual([CLIENT, 21])
        expect(first.nextCursor).toBe('21')
        const second = await run('listWorkspaces', { query: { limit: '2', cursor: first.nextCursor } })
        expect(second.data.map(workspace => workspace.id)).toEqual([22])
        expect(second.nextCursor).toBeNull()
    })

    it('ends on a page that holds exactly the rest', async () => {
        await expect(run('listWorkspaces', { query: { limit: '3' } })).resolves.toMatchObject({ nextCursor: null })
    })

    it('finds a client by its external id, or the workspaces of a status', async () => {
        expect((await run('listWorkspaces', { query: { externalId: 'crm-21' } })).data.map(workspace => workspace.id)).toEqual([21])
        expect((await run('listWorkspaces', { query: { status: 'archived' } })).data.map(workspace => workspace.id)).toEqual([22])
    })

    it('refuses a cursor it did not give', async () => {
        await expect(run('listWorkspaces', { query: { cursor: String(RIVAL_WORKSPACE) } })).rejects.toMatchObject({ status: 400, code: 'invalid_request' })
        await expect(run('listWorkspaces', { query: { cursor: 'abc' } })).rejects.toMatchObject({ status: 400, code: 'invalid_request' })
    })
})

describe('updateOrganizationBrand', () => {
    it('changes only the fields sent, clears the ones sent as null, and answers the organization as it is now', async () => {
        world.rows('organizations')[0].docs_url = 'https://docs.nordlys.test'
        const view = await run('updateOrganizationBrand', { body: { color: '#112233', supportEmail: null } })
        expect(view.brand).toEqual({ name: 'Nordlys', color: '#112233', iconUrl: 'https://cdn.test/nordlys.webp', supportEmail: null, docsUrl: 'https://docs.nordlys.test', termsUrl: null, privacyUrl: null, billingUrl: null, theme: null })
        expect(world.rows('organizations').find(row => row.id === NORDLYS)).toMatchObject({ color: '#112233', support_email: null, docs_url: 'https://docs.nordlys.test', name: 'Nordlys' })
    })
})

describe('updateOrganizationBrand icon', () => {
    // A 1×1 PNG: the size is checked when the icon is hosted, past what this test reaches.
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

    beforeEach(() => {
        mocks.icons.length = 0
    })

    it('takes a file in base64, alone, and keeps every other field', async () => {
        await run('updateOrganizationBrand', { body: { icon: { contentType: 'image/png', data: PNG } } })
        expect(mocks.icons[0]).toMatchObject({ type: 'image/png', size: Buffer.from(PNG, 'base64').byteLength })
        expect(world.rows('organizations').find(row => row.id === NORDLYS)).toMatchObject({ name: 'Nordlys' })
    })

    it('downloads a link and names the format it found', async () => {
        mocks.fetchLogo.mockResolvedValue({ ok: true, bytes: new Uint8Array(Buffer.from(PNG, 'base64')) })
        await run('updateOrganizationBrand', { body: { icon: { url: 'https://nordlys.test/logo.png' }, color: '#112233' } })
        expect(mocks.fetchLogo).toHaveBeenCalledWith('https://nordlys.test/logo.png')
        expect(mocks.icons[0]).toMatchObject({ type: 'image/png' })
        expect(world.rows('organizations').find(row => row.id === NORDLYS)).toMatchObject({ color: '#112233' })
    })

    it('says why a link gave no image', async () => {
        mocks.fetchLogo.mockResolvedValue({ ok: false, error: 'No logo found', code: 'noLogoFound' })
        await expect(run('updateOrganizationBrand', { body: { icon: { url: 'https://nordlys.test/missing.png' } } })).rejects.toMatchObject({ code: 'noLogoFound' })
        expect(mocks.icons).toEqual([])
    })

    it('says an image it cannot read is unreadable, rather than failing', async () => {
        mocks.fetchLogo.mockResolvedValue({ ok: true, bytes: new Uint8Array(Buffer.from('not an image')) })
        await expect(run('updateOrganizationBrand', { body: { icon: { url: 'https://nordlys.test/favicon.ico' } } })).rejects.toMatchObject({ code: 'imageUnreadable' })
        expect(mocks.icons).toEqual([])
    })

    it('refuses a link that is not https', async () => {
        await expect(run('updateOrganizationBrand', { body: { icon: { url: 'http://nordlys.test/logo.png' } } })).rejects.toBeInstanceOf(ZodError)
    })
})

describe('domains', () => {
    beforeEach(() => {
        vi.stubEnv('ORGANIZATION_ROOT_DOMAIN', 'rerun.work')
        open({ organization_domains: [], organization_email_domains: [], published_files: [] })
        return () => vi.unstubAllEnvs()
    })

    it('answers every domain with the records to publish after adding one', async () => {
        const answer = await run('addDomain', { body: { hostname: 'app.nordlys.test' } })
        expect(answer.defaultHostname).toBe('nordlys.rerun.work')
        expect(answer.domains).toEqual([expect.objectContaining({ hostname: 'app.nordlys.test', status: 'pending', records: [expect.objectContaining({ type: 'CNAME' }), expect.objectContaining({ type: 'TXT' })] })])
        expect((await run('getDomains')).domains).toHaveLength(1)
    })

    it('adds the domain of the pages apart from the ones of the app', async () => {
        const answer = await run('addDomain', { body: { hostname: 'pages.nordlys.test', kind: 'pages' } })
        expect(answer.domains).toEqual([])
        expect(answer.pages).toMatchObject({ hostname: 'pages.nordlys.test' })
    })

    it('removes a domain, and answers one it does not know as missing', async () => {
        await run('addDomain', { body: { hostname: 'app.nordlys.test' } })
        // The fake database numbers its rows; Postgres gives a uuid, which the path checks.
        const domainId = '00000000-0000-4000-8000-0000000d0001'
        world.rows('organization_domains')[0].id = domainId
        expect((await run('removeDomain', { params: { domainId } })).domains).toEqual([])
        await expect(run('removeDomain', { params: { domainId } })).rejects.toMatchObject({ code: 'domainNotFound' })
    })

    it('says an email domain cannot be set where emails have no domains of their own', async () => {
        await expect(run('setEmailDomain', { params: { purpose: 'sending' }, body: { domain: 'mail.nordlys.test' } })).rejects.toMatchObject({ code: 'emailDomainsUnavailable' })
    })
})

describe('updateWorkspaceMember', () => {
    const CLIENT_MEMBER = '00000000-0000-4000-8000-0000000a0099'
    const memberOf = () => world.rows('workspace_members').find(row => row.user_id === CLIENT_MEMBER)

    beforeEach(() => open({ workspace_members: [...(organizationTables().workspace_members ?? []), memberRow(CLIENT_MEMBER, CLIENT, { role: 'member' })] }))

    it('narrows a member to some Boxes as it makes them a member', async () => {
        await run('updateWorkspaceMember', { params: { workspaceId: String(CLIENT), userId: CLIENT_MEMBER }, body: { role: 'member', boxScope: 'assigned' } })
        expect(memberOf()).toMatchObject({ role: 'member', box_scope: 'assigned' })
    })

    it("logs the Box scope it changes in the client's audit log, signed by the organization, through the API", async () => {
        await run('updateWorkspaceMember', { params: { workspaceId: String(CLIENT), userId: CLIENT_MEMBER }, body: { boxScope: 'assigned' } })
        expect(mocks.auditCalls).toEqual([{ source: 'api', by: { kind: 'organization' } }])
        await vi.waitFor(() => expect(mocks.recordAudit).toHaveBeenCalledExactlyOnceWith(CLIENT, { kind: 'organization' }, expect.objectContaining({ action: 'boxAccessChanged', before: 'Every Box', after: 'Assigned Boxes' })))
    })

    it('refuses an admin limited to some Boxes without writing the role', async () => {
        await expect(run('updateWorkspaceMember', { params: { workspaceId: String(CLIENT), userId: CLIENT_MEMBER }, body: { role: 'admin', boxScope: 'assigned' } })).rejects.toMatchObject({ code: 'adminsReachEveryBox' })
        expect(memberOf()).toMatchObject({ role: 'member', box_scope: 'all' })
    })
})

describe('roles', () => {
    const CLIENT_MEMBER = '00000000-0000-4000-8000-0000000a0099'
    const [ADMIN_ROLE, MEMBER_ROLE, LEAD_ROLE, SALES_ROLE] = [1, 2, 3, 4].map(n => `00000000-0000-4000-8000-0000000b000${n}`)
    const role = (id: string, overrides: Record<string, unknown>) => ({ id, workspace_id: CLIENT, default_key: null, name: null, permissions: [], template_id: null, created_at: '2026-12-01T00:00:00Z', ...overrides })
    const roles = [
        role(ADMIN_ROLE, { kind: 'admin' }),
        role(MEMBER_ROLE, { kind: 'default', default_key: 'member', permissions: ['coworkers.use'] }),
        role(LEAD_ROLE, { kind: 'custom', name: 'Team lead', permissions: ['coworkers.use', 'boxes.manageAll'], created_at: '2026-12-02T00:00:00Z' }),
        role(SALES_ROLE, { kind: 'custom', name: 'Sales', permissions: ['brain.read'], created_at: '2026-12-03T00:00:00Z' }),
    ]
    const memberOf = () => world.rows('workspace_members').find(row => row.user_id === CLIENT_MEMBER)
    const target = { workspaceId: String(CLIENT), userId: CLIENT_MEMBER }

    beforeEach(() => open({ workspace_roles: roles, workspace_members: [...(organizationTables().workspace_members ?? []), memberRow(CLIENT_MEMBER, CLIENT, { role: 'member', role_id: MEMBER_ROLE })] }))

    it('gives a member any role of the workspace by its id', async () => {
        await run('updateWorkspaceMember', { params: target, body: { roleId: SALES_ROLE, role: 'admin' } })
        expect(memberOf()).toMatchObject({ role_id: SALES_ROLE })
    })

    it('refuses a role that manages every Box with a narrower scope, before writing it', async () => {
        await expect(run('updateWorkspaceMember', { params: target, body: { roleId: LEAD_ROLE, boxScope: 'assigned' } })).rejects.toMatchObject({ code: 'adminsReachEveryBox' })
        expect(memberOf()).toMatchObject({ role_id: MEMBER_ROLE, box_scope: 'all' })
    })

    it('reads each member with the id and the name of their role', async () => {
        const { members } = await run('listWorkspaceMembers', { params: { workspaceId: String(CLIENT) } })
        expect(members.find(member => member.userId === CLIENT_MEMBER)).toMatchObject({ role: 'member', roleId: MEMBER_ROLE, roleName: 'Member' })
    })

    it('lists the roles of a workspace, Admin holding every permission', async () => {
        const answer = await run('listWorkspaceRoles', { params: { workspaceId: String(CLIENT) } })
        expect(answer.roles.map(each => each.name)).toEqual(['Admin', 'Member', 'Team lead', 'Sales'])
        expect(answer.roles[0].permissions).toContain('workspace.billing')
    })

    it("invites with one of the organization's roles, by the id it pushed", async () => {
        const created = await run('createRole', { body: { name: 'Agency support', permissions: ['brain.read'], reach: { kind: 'all' } } })
        await run('addWorkspaceMember', { params: { workspaceId: String(CLIENT) }, body: { email: 'new@acme.test', roleId: created.id } })
        const pushedRow = world.rows('workspace_roles').find(row => row.workspace_id === CLIENT && row.template_id === created.id)
        expect(world.rows('workspace_invitations').find(row => row.email === 'new@acme.test')).toMatchObject({ role: 'member', role_id: pushedRow?.id })
    })

    it('leaves a pending invitation its role when the legacy value sent back is the one it reads as', async () => {
        const created = await run('createRole', { body: { name: 'Agency support', permissions: ['brain.read'], reach: { kind: 'all' } } })
        await run('addWorkspaceMember', { params: { workspaceId: String(CLIENT) }, body: { email: 'new@acme.test', roleId: created.id } })
        await run('addWorkspaceMember', { params: { workspaceId: String(CLIENT) }, body: { email: 'new@acme.test', role: 'member', notify: false } })
        const pushedRow = world.rows('workspace_roles').find(row => row.workspace_id === CLIENT && row.template_id === created.id)
        expect(world.rows('workspace_invitations').find(row => row.email === 'new@acme.test')).toMatchObject({ role_id: pushedRow?.id })
    })

    it('refuses a role the workspace does not hold', async () => {
        await expect(run('addWorkspaceMember', { params: { workspaceId: String(CLIENT) }, body: { email: 'new@acme.test', roleId: '00000000-0000-4000-8000-00000000ffff' } })).rejects.toMatchObject({ code: 'roleNotFound' })
    })
})

describe('resizeWorkspace', () => {
    it('writes the size, resizes the machine and answers the workspace at its new size', async () => {
        await expect(run('resizeWorkspace', { params: { workspaceId: String(CLIENT) }, body: { size: 'large' } })).resolves.toMatchObject({ id: CLIENT, machineSize: 'large' })
        expect(mocks.applyMachineSize).toHaveBeenCalledExactlyOnceWith(CLIENT)
    })

    it('is for the keys of an owner', async () => {
        const admin: OrganizationApiCall = { ctx: organizationContext(world, { role: 'admin' }), key: { id: 'key-1', access: 'write' } }
        await expect(runOrganizationOperation(admin, 'resizeWorkspace', { params: { workspaceId: String(CLIENT) }, query: {}, body: { size: 'large' } })).rejects.toMatchObject({ code: 'forbidden' })
        expect(mocks.applyMachineSize).not.toHaveBeenCalled()
    })

    it('refuses a size it does not sell', async () => {
        await expect(run('resizeWorkspace', { params: { workspaceId: String(CLIENT) }, body: { size: 'huge' } })).rejects.toBeInstanceOf(Error)
        expect(mocks.applyMachineSize).not.toHaveBeenCalled()
    })
})

describe('the access of the clients', () => {
    // A client of the API written before the Chief of Staff never names it: its call keeps what is set.
    const withoutChief = Object.fromEntries(Object.entries(FULL_ACCESS).filter(([feature]) => feature !== 'chiefOfStaff'))

    it("keeps the defaults' Chief of Staff when a call leaves it out, and changes it when one names it", async () => {
        await run('updateAccessDefaults', { body: { settings: { features: { ...FULL_ACCESS, chiefOfStaff: true } } } })
        await expect(run('updateAccessDefaults', { body: { settings: { features: { ...withoutChief, vault: false } } } })).resolves.toMatchObject({ settings: { features: { chiefOfStaff: true, vault: false } } })
        await expect(run('updateAccessDefaults', { body: { settings: { features: { ...FULL_ACCESS, chiefOfStaff: false } } } })).resolves.toMatchObject({ settings: { features: { chiefOfStaff: false } } })
    })

    it("keeps a workspace's Chief of Staff when a call leaves it out", async () => {
        open({ workspaces: [workspaceRow(CLIENT, { name: 'Acme', organization_settings: { features: { ...FULL_ACCESS, chiefOfStaff: true } } })] })
        const params = { workspaceId: String(CLIENT) }
        await expect(run('updateWorkspaceAccess', { params, body: { settings: { features: { ...withoutChief, vault: false } } } })).resolves.toMatchObject({ followsDefaults: false, settings: { features: { chiefOfStaff: true, vault: false } } })
        await expect(run('updateWorkspaceAccess', { params, body: { settings: { features: { ...FULL_ACCESS, chiefOfStaff: false } } } })).resolves.toMatchObject({ settings: { features: { chiefOfStaff: false } } })
    })
})

describe('the access profiles', () => {
    const profiles = async () => (await run('listAccessProfiles')).data

    it('writes one, puts a client on it, and says so on the client', async () => {
        const profile = await run('createAccessProfile', { body: { name: 'Light', settings: { features: { ...FULL_ACCESS, vault: false } } } })
        expect(profile).toMatchObject({ name: 'Light', isDefault: false, workspaceIds: [] })
        const params = { profileId: profile.id }
        await expect(run('assignAccessProfile', { params, body: { workspaceIds: [CLIENT] } })).resolves.toMatchObject({ workspaceIds: [CLIENT] })
        await expect(run('getWorkspaceAccess', { params: { workspaceId: String(CLIENT) } })).resolves.toMatchObject({ followsDefaults: false, profile: { id: profile.id, name: 'Light' }, settings: { features: { vault: false } } })
        await expect(run('deleteAccessProfile', { params, query: { confirm: 'true' } })).rejects.toMatchObject({ code: 'accessProfileInUse' })
        await expect(run('assignAccessProfile', { params, body: { workspaceIds: [RIVAL_WORKSPACE] } })).rejects.toMatchObject({ code: 'workspaceNotFound' })
    })

    it('keeps the Chief of Staff of a profile a call does not name', async () => {
        const [{ id }] = await profiles()
        const withoutChief = Object.fromEntries(Object.entries(FULL_ACCESS).filter(([feature]) => feature !== 'chiefOfStaff'))
        await run('updateAccessProfile', { params: { profileId: id }, body: { settings: { features: { ...FULL_ACCESS, chiefOfStaff: true } } } })
        await expect(run('updateAccessProfile', { params: { profileId: id }, body: { name: 'Everyone', settings: { features: { ...withoutChief, brain: false } } } })).resolves.toMatchObject({ name: 'Everyone', settings: { features: { chiefOfStaff: true, brain: false } } })
    })

    it('moves the default, which the calls written before the profiles then read', async () => {
        const profile = await run('createAccessProfile', { body: { name: 'Light', settings: { features: { ...FULL_ACCESS, vault: false } } } })
        await run('updateAccessProfile', { params: { profileId: profile.id }, body: { isDefault: true } })
        expect((await profiles()).map(({ name, isDefault }) => [name, isDefault])).toEqual([['Light', true], ['Most clients', false]])
        await expect(run('getAccessDefaults')).resolves.toMatchObject({ settings: { features: { vault: false } } })
        await expect(run('getWorkspaceAccess', { params: { workspaceId: String(CLIENT) } })).resolves.toMatchObject({ profile: { name: 'Most clients' }, settings: { features: { vault: true } } })
    })
})

describe('the AI profiles', () => {
    const KEY = 'sk-or-v1-agency-key-aaaa'
    const fast = { id: 'rerun-fast', name: null, description: null, model: null, keyId: null }

    beforeEach(() => {
        process.env.SUPABASE_SECRET_KEY ??= 'test-service-key'
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: {} }))
    })

    afterEach(() => void vi.mocked(globalThis.fetch).mockRestore())

    it('writes one, puts a client on it, and says so on the client', async () => {
        const profile = await run('createAiProfile', { body: { name: 'Light', levels: [fast] } })
        const params = { profileId: profile.id }
        await expect(run('assignAiProfile', { params, body: { workspaceIds: [CLIENT] } })).resolves.toMatchObject({ name: 'Light', workspaceIds: [CLIENT] })
        await expect(run('getWorkspaceModels', { params: { workspaceId: String(CLIENT) } })).resolves.toMatchObject({ settings: null, profile: { id: profile.id, name: 'Light' } })
        await expect(run('deleteAiProfile', { params, query: { confirm: 'true' } })).rejects.toMatchObject({ code: 'aiProfileInUse' })
        await expect(run('assignAiProfile', { params, body: { workspaceIds: [RIVAL_WORKSPACE] } })).rejects.toMatchObject({ code: 'workspaceNotFound' })
    })

    it('pays a level with a key that is never given back', async () => {
        const key = await run('createModelKey', { body: { name: 'Agency', key: KEY } })
        const profile = await run('createAiProfile', { body: { name: 'Premium', levels: [{ ...fast, keyId: key.id }] } })
        const { data } = await run('listModelKeys')
        expect(data).toEqual([{ id: key.id, name: 'Agency', hint: 'aaaa', error: null, profileIds: [profile.id] }])
        expect(JSON.stringify([key, profile, data])).not.toContain(KEY)
        await expect(run('deleteModelKey', { params: { keyId: key.id }, query: { confirm: 'true' } })).rejects.toMatchObject({ code: 'organizationModelKeyInUse' })
    })
})

describe('getWorkspace', () => {
    it('reads a workspace of the organization, and none of another', async () => {
        await expect(run('getWorkspace', { params: { workspaceId: String(CLIENT) } })).resolves.toMatchObject({ id: CLIENT, name: 'Acme', setup: null })
        await expect(run('getWorkspace', { params: { workspaceId: String(RIVAL_WORKSPACE) } })).rejects.toMatchObject({ code: 'workspaceNotFound' })
    })

    it('reads as failed a setup nothing has written to for longer than its task lasts', async () => {
        const steps = [{ name: 'boxes', status: 'ready' }, { name: 'coworker:1:Ada', status: 'running' }]
        open({ workspaces: [workspaceRow(CLIENT, { organization_setup: { status: 'running', steps, updatedAt: new Date(Date.now() - 61 * 60_000).toISOString() } })] })
        await expect(run('getWorkspace', { params: { workspaceId: String(CLIENT) } })).resolves.toMatchObject({
            setup: { status: 'failed', steps: [{ name: 'boxes', status: 'ready' }, { name: 'coworker:1:Ada', status: 'failed', error: expect.stringContaining('stopped') }] },
        })
        expect(world.rows('workspaces')[0].organization_setup).toMatchObject({ status: 'running' })

        open({ workspaces: [workspaceRow(CLIENT, { organization_setup: { status: 'running', steps, updatedAt: new Date(Date.now() - 5 * 60_000).toISOString() } })] })
        await expect(run('getWorkspace', { params: { workspaceId: String(CLIENT) } })).resolves.toMatchObject({ setup: { status: 'running', steps } })
    })
})
