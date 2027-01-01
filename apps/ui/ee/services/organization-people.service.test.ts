import { FULL_ACCESS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, CLIENT, CLIENT_ADMIN, EMAILS, HAVRE, memberRow, organizationContext, organizationWorld, OWNER, RIVAL_CLIENT, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: vi.fn() }))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: vi.fn(async () => {}) }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))
vi.mock('@rerun/cloud/organizations.server', () => ({ organizationBrandOfWorkspace: async () => null }))
vi.mock('@rerun/cloud/email', () => ({ EMAIL_DELIVERY: false, sendWorkspaceInviteEmail: vi.fn(), BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn() }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/app/api/_services/remote-computers.service', () => ({ revokeMemberComputers: vi.fn(async () => {}) }))
vi.mock('./organization-workspace-access.service', () => ({ loadOrganizationDefaults: async () => ({ features: FULL_ACCESS }) }))

const { giveOrganizationRole, loadConsoleRoles, makeOrganizationPersonMember } = await import('./organization-people.service')
const { createOrganizationRole, listOrganizationRoles } = await import('./organization-roles.service')

const BAKERY = 21
const LEO = '00000000-0000-4000-8000-0000000a0f01'
const MIA = '00000000-0000-4000-8000-0000000a0f02'

const seeded = (workspaceId: number) => [
    { id: `admin-${workspaceId}`, workspace_id: workspaceId, kind: 'admin', default_key: null, name: null, permissions: [], template_id: null, created_at: '1' },
    { id: `member-${workspaceId}`, workspace_id: workspaceId, kind: 'default', default_key: 'member', name: null, permissions: ['coworkers.use'], template_id: null, created_at: '1' },
]

let world: OrganizationWorld
const ctx = () => organizationContext(world)
const membership = (userId: string, workspaceId: number) => world.rows('workspace_members').find(row => row.user_id === userId && row.workspace_id === workspaceId)!
const roleOf = async (userId: string, workspaceId: number) => (await loadConsoleRoles(ctx())).people.find(person => person.id === userId && person.workspaceId === workspaceId)?.role
const support = (reach: { kind: 'all' } | { kind: 'chosen'; workspaceIds: number[] } = { kind: 'all' }) => createOrganizationRole(ctx(), { name: 'Support', permissions: ['brain.read'], reach })

beforeEach(() => {
    world = organizationWorld(
        {
            workspaces: [workspaceRow(CLIENT, { name: 'Acme' }), workspaceRow(BAKERY, { name: 'Bakery' }), workspaceRow(RIVAL_WORKSPACE, { name: 'Rival', organization_id: HAVRE })],
            workspace_roles: [...seeded(CLIENT), ...seeded(BAKERY), ...seeded(RIVAL_WORKSPACE), { id: 'intern', workspace_id: BAKERY, kind: 'custom', default_key: null, name: 'Intern', permissions: [], template_id: null, created_at: '2' }],
            workspace_members: [
                memberRow(CLIENT_ADMIN, CLIENT, { role_id: `admin-${CLIENT}` }),
                memberRow(OWNER, CLIENT, { role_id: `admin-${CLIENT}`, organization_staff: true }),
                memberRow(LEO, CLIENT, { role: 'member', role_id: `member-${CLIENT}` }),
                memberRow(LEO, BAKERY, { role_id: `admin-${BAKERY}` }),
                memberRow(ADMIN, BAKERY, { role_id: `admin-${BAKERY}` }),
                memberRow(MIA, BAKERY, { role: 'member', role_id: 'intern' }),
                memberRow(RIVAL_CLIENT, RIVAL_WORKSPACE, { role_id: `admin-${RIVAL_WORKSPACE}` }),
            ],
            workspace_invitations: [
                { id: 'i1', workspace_id: BAKERY, email: 'new@bakery.test', status: 'pending', role: 'member', role_id: `member-${BAKERY}`, created_at: '1' },
                { id: 'i2', workspace_id: BAKERY, email: 'gone@bakery.test', status: 'revoked', role: 'member', role_id: `member-${BAKERY}`, created_at: '1' },
            ],
        },
        undefined,
        { ...EMAILS, [LEO]: 'leo@acme.test', [MIA]: 'mia@bakery.test' },
    )
    withServiceRole(world)
})

describe('the people of every client', () => {
    it('are its own, invited ones included, without the organization’s team nor the people of another one', async () => {
        const { people, clients } = await loadConsoleRoles(ctx())
        expect(clients.map(client => client.name).sort()).toEqual(['Acme', 'Bakery'])
        expect(people.map(person => [person.name, person.workspaceId, person.role.ref, person.invited])).toEqual([
            ['client', CLIENT, 'admin', false],
            ['leo', CLIENT, 'member', false],
            ['leo', BAKERY, 'admin', false],
            ['admin', BAKERY, 'admin', false],
            ['mia', BAKERY, 'intern', false],
            ['new@bakery.test', BAKERY, 'member', true],
        ])
        expect(people.some(person => person.id === OWNER)).toBe(false)
    })

    it('say who is the last Admin of their client', async () => {
        const { people } = await loadConsoleRoles(ctx())
        expect(people.filter(person => person.lastAdmin).map(person => person.id)).toEqual([CLIENT_ADMIN])
    })

    it('are read in one go, however many clients and people there are', async () => {
        const reads = () => world.chains.length
        await loadConsoleRoles(ctx())
        const few = reads()
        for (let id = 100; id < 140; id += 1) {
            world.rows('workspaces').push(workspaceRow(id))
            world.rows('workspace_roles').push(...seeded(id))
            world.rows('workspace_members').push(memberRow(LEO, id, { role_id: `admin-${id}` }))
        }
        await loadConsoleRoles(ctx())
        expect(reads() - few).toBe(few)
    })
})

describe('a role given from the console', () => {
    it('replaces the one the person had in that client, and only there', async () => {
        const role = await support()
        await expect(giveOrganizationRole(ctx(), CLIENT, LEO, role.id)).resolves.toEqual({ ok: true })
        expect(await roleOf(LEO, CLIENT)).toEqual({ ref: role.id, kind: 'organization', name: 'Support' })
        expect((await roleOf(LEO, BAKERY))?.ref).toBe('admin')
    })

    it('never takes the last Admin of a client away, and leaves the role where it was', async () => {
        const role = await support({ kind: 'chosen', workspaceIds: [BAKERY] })
        await expect(giveOrganizationRole(ctx(), CLIENT, CLIENT_ADMIN, role.id)).resolves.toMatchObject({ ok: false, code: 'needsAdmin' })
        expect(membership(CLIENT_ADMIN, CLIENT).role_id).toBe(`admin-${CLIENT}`)
        expect((await listOrganizationRoles(ctx()))[0].reach).toEqual({ kind: 'chosen', workspaceIds: [BAKERY] })
    })

    it('reaches every client once it is given to someone outside the ones it was kept to', async () => {
        const role = await support({ kind: 'chosen', workspaceIds: [BAKERY] })
        await giveOrganizationRole(ctx(), BAKERY, MIA, role.id)
        expect((await listOrganizationRoles(ctx()))[0].reach.kind).toBe('chosen')
        await giveOrganizationRole(ctx(), CLIENT, LEO, role.id)
        expect((await listOrganizationRoles(ctx()))[0].reach).toEqual({ kind: 'all' })
        expect((await roleOf(MIA, BAKERY))?.ref).toBe(role.id)
    })

    it('goes to nobody outside the client, nor to someone invited, nor to another organization', async () => {
        const role = await support()
        await expect(giveOrganizationRole(ctx(), CLIENT, MIA, role.id)).resolves.toMatchObject({ ok: false, code: 'userNotMember' })
        await expect(giveOrganizationRole(ctx(), CLIENT, OWNER, role.id)).resolves.toMatchObject({ ok: false, code: 'userNotMember' })
        await expect(giveOrganizationRole(ctx(), BAKERY, 'i1', role.id)).resolves.toMatchObject({ ok: false, code: 'userNotMember' })
        await expect(giveOrganizationRole(ctx(), RIVAL_WORKSPACE, RIVAL_CLIENT, role.id)).rejects.toMatchObject({ code: 'workspaceNotFound' })
        await expect(giveOrganizationRole(ctx(), CLIENT, LEO, 'nope')).rejects.toMatchObject({ code: 'roleNotFound' })
    })

    it('is taken back by making the person a Member', async () => {
        const role = await support()
        await giveOrganizationRole(ctx(), CLIENT, LEO, role.id)
        await expect(makeOrganizationPersonMember(ctx(), CLIENT, LEO)).resolves.toEqual({ ok: true })
        expect((await roleOf(LEO, CLIENT))?.ref).toBe('member')
        await expect(makeOrganizationPersonMember(ctx(), CLIENT, CLIENT_ADMIN)).resolves.toMatchObject({ ok: false, code: 'needsAdmin' })
    })
})
