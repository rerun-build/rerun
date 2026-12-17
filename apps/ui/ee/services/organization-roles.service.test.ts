import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CLIENT, CLIENT_ADMIN, HAVRE, organizationContext, organizationWorld, RIVAL_WORKSPACE, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'

vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: vi.fn(async () => {}) }))
vi.mock('./organization-templates.service', () => ({ templateWorkspaces: async () => [] }))
vi.mock('./organization-workspace-access.service', () => ({ loadOrganizationDefaults: async () => ({ features: {} }) }))

const { createOrganizationRole, deleteOrganizationRole, listOrganizationRoles, pushOrganizationRolesInto, updateOrganizationRole } = await import('./organization-roles.service')

const BAKERY = 21
const LEO = '00000000-0000-4000-8000-0000000a0f01'

const seeded = (workspaceId: number) => [
    { id: `admin-${workspaceId}`, workspace_id: workspaceId, kind: 'admin', default_key: null, name: null, permissions: [], template_id: null, created_at: '2026-12-01T00:00:00Z' },
    { id: `member-${workspaceId}`, workspace_id: workspaceId, kind: 'default', default_key: 'member', name: null, permissions: ['coworkers.use'], template_id: null, created_at: '2026-12-01T00:00:00Z' },
]

let world: OrganizationWorld
const ctx = () => organizationContext(world)
const pushed = (templateId: string) => world.rows('workspace_roles').filter(row => row.template_id === templateId)

beforeEach(() => {
    world = organizationWorld({
        workspaces: [workspaceRow(CLIENT, { name: 'Acme' }), workspaceRow(BAKERY, { name: 'Bakery' }), workspaceRow(RIVAL_WORKSPACE, { name: 'Rival', organization_id: HAVRE })],
        workspace_roles: [...seeded(CLIENT), ...seeded(BAKERY), ...seeded(RIVAL_WORKSPACE)],
    })
})

describe("an organization's role", () => {
    it('is pushed into every workspace of the organization, and never elsewhere', async () => {
        const role = await createOrganizationRole(ctx(), { name: 'Agency support', permissions: ['brain.read'], reach: { kind: 'all' } })
        expect(pushed(role.id).map(row => row.workspace_id).sort()).toEqual([CLIENT, BAKERY])
        expect(pushed(role.id)[0]).toMatchObject({ kind: 'organization', name: 'Agency support', permissions: ['brain.read'] })
    })

    it('rewrites what each workspace holds, and leaves a workspace it no longer reaches with its people as Members', async () => {
        const role = await createOrganizationRole(ctx(), { name: 'Support', permissions: ['brain.read'], reach: { kind: 'all' } })
        const inBakery = pushed(role.id).find(row => row.workspace_id === BAKERY)!
        world.rows('workspace_members').push({ user_id: LEO, workspace_id: BAKERY, role: 'member', role_id: inBakery.id, box_scope: 'all', organization_staff: false, created_at: '2026-12-02T00:00:00Z' })
        expect((await listOrganizationRoles(ctx()))[0].memberCount).toBe(1)

        await updateOrganizationRole(ctx(), role.id, { name: 'Support', permissions: ['brain.read', 'brain.edit'], reach: { kind: 'chosen', workspaceIds: [CLIENT] } })

        expect(pushed(role.id).map(row => row.workspace_id)).toEqual([CLIENT])
        expect(pushed(role.id)[0].permissions).toEqual(['brain.read', 'brain.edit'])
        expect(world.rows('workspace_members').find(row => row.user_id === LEO)?.role_id).toBe(`member-${BAKERY}`)
    })

    it('goes away everywhere once deleted, its people becoming Members', async () => {
        const role = await createOrganizationRole(ctx(), { name: 'Support', permissions: [], reach: { kind: 'all' } })
        const inClient = pushed(role.id).find(row => row.workspace_id === CLIENT)!
        const admin = world.rows('workspace_members').find(row => row.user_id === CLIENT_ADMIN)!
        Object.assign(admin, { role_id: inClient.id })

        await deleteOrganizationRole(ctx(), role.id)

        expect(pushed(role.id)).toEqual([])
        expect(world.rows('organization_role_templates')).toEqual([])
        expect(admin.role_id).toBe(`member-${CLIENT}`)
    })

    it('refuses a name taken in the organization, and a workspace of another one', async () => {
        await createOrganizationRole(ctx(), { name: 'Support', permissions: [], reach: { kind: 'all' } })
        await expect(createOrganizationRole(ctx(), { name: ' support ', permissions: [], reach: { kind: 'all' } })).rejects.toMatchObject({ code: 'roleNameTaken' })
        await expect(createOrganizationRole(ctx(), { name: 'Other', permissions: [], reach: { kind: 'chosen', workspaceIds: [RIVAL_WORKSPACE] } })).rejects.toMatchObject({ code: 'workspaceNotFound' })
        expect(world.rows('workspace_roles').some(row => row.workspace_id === RIVAL_WORKSPACE && row.kind === 'organization')).toBe(false)
    })

    it('keeps only the permissions the catalog knows', async () => {
        const role = await createOrganizationRole(ctx(), { name: 'Support', permissions: ['brain.read', 'nope.never' as never], reach: { kind: 'all' } })
        expect(role.permissions).toEqual(['brain.read'])
    })

    it('reaches a workspace made later', async () => {
        const role = await createOrganizationRole(ctx(), { name: 'Support', permissions: ['brain.read'], reach: { kind: 'all' } })
        world.rows('workspaces').push(workspaceRow(22, { name: 'New' }))
        await pushOrganizationRolesInto(ctx(), 22)
        expect(pushed(role.id).map(row => row.workspace_id).sort()).toEqual([CLIENT, BAKERY, 22])
    })
})
