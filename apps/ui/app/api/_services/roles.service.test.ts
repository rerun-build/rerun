import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, type PermissionKey } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { fakeSupabase, keeps, writeMethodOf, type SupabaseCall } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({ recordAudit: vi.fn(async () => {}), emitMemberEvent: vi.fn(async () => {}) }))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitMemberEvent: mocks.emitMemberEvent }))
vi.mock('@/app/api/_services/members.service', () => ({ resolveMemberIdentities: async () => new Map() }))

const { adminEditor, assignMemberRole, assignMemberRoleAs, createRole, deleteRole, resetRole, resolveWorkspaceRole, setRolePermissions } = await import('./roles.service')

const WS = 7
const ADMIN_ROLE = 'role-admin'
const MANAGER_ROLE = 'role-manager'
const MEMBER_ROLE = 'role-member'
const CUSTOM_ROLE = 'role-custom'

type Row = Record<string, unknown>

// Rows that reads and writes share, the few verbs the service uses.
function rowsDatabase(tables: Record<string, Row[]>, defaults: Record<string, () => Row> = {}) {
    let drawn = 0
    const rows = (table: string) => (tables[table] ??= [])
    const matching = (table: string, calls: readonly SupabaseCall[]) => rows(table).filter(row => calls.every(call => keeps(row, call)))
    const shape = (calls: readonly SupabaseCall[], found: Row[]) => {
        if (calls.some(call => call.method === 'select' && (call.args[1] as { head?: boolean } | undefined)?.head)) return { count: found.length }
        if (calls.some(call => call.method === 'single' || call.method === 'maybeSingle')) return { data: found[0] ?? null }
        return { data: found.map(row => ({ ...row })) }
    }
    const db = fakeSupabase((table, calls) => {
        if (table === 'rpc:delete_workspace_role') return deleteRoleInOneStep(calls[0].args[1] as { p_workspace_id: number; p_role_id: string; p_replacement_id?: string })
        const method = writeMethodOf(calls)
        if (!method) return shape(calls, matching(table, calls))
        const write = calls.find(call => call.method === method)!
        if (method === 'insert') {
            const row = { id: `${table}-${++drawn}`, ...defaults[table]?.(), ...(write.args[0] as Row) }
            rows(table).push(row)
            return shape(calls, [row])
        }
        const found = matching(table, calls)
        if (method === 'delete') tables[table] = rows(table).filter(row => !found.includes(row))
        else for (const row of found) Object.assign(row, write.args[0] as Row)
        return shape(calls, found)
    })
    // delete_workspace_role(): the invitations and the members move, then the role goes.
    function deleteRoleInOneStep({ p_workspace_id, p_role_id, p_replacement_id }: { p_workspace_id: number; p_role_id: string; p_replacement_id?: string }) {
        const inWorkspace = (row: Row) => row.workspace_id === p_workspace_id && row.role_id === p_role_id
        const fallback = p_replacement_id ?? rows('workspace_roles').find(row => row.workspace_id === p_workspace_id && row.default_key === 'member')?.id
        for (const row of rows('workspace_invitations').filter(inWorkspace)) row.role_id = fallback
        const moved = p_replacement_id ? rows('workspace_members').filter(inWorkspace) : []
        for (const row of moved) row.role_id = p_replacement_id
        tables.workspace_roles = rows('workspace_roles').filter(row => row.id !== p_role_id)
        return { data: moved.map(row => row.user_id) }
    }
    return { client: db.client, rows }
}

let db: ReturnType<typeof rowsDatabase>

const role = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, workspace_id: WS, kind, default_key: null, name: null, permissions: [], template_id: null, created_at: '2026-12-17T10:00:00Z', ...extra })

beforeEach(() => {
    vi.clearAllMocks()
    db = rowsDatabase(
        {
            workspace_roles: [
                role(ADMIN_ROLE, 'admin'),
                role(MANAGER_ROLE, 'default', { default_key: 'manager', permissions: [...DEFAULT_ROLE_PERMISSIONS.manager] }),
                role(MEMBER_ROLE, 'default', { default_key: 'member', permissions: [...DEFAULT_ROLE_PERMISSIONS.member] }),
                role(CUSTOM_ROLE, 'custom', { name: 'Sales', permissions: ['brain.read'] }),
            ],
            workspace_members: [
                { user_id: 'ada', workspace_id: WS, role: 'admin', role_id: ADMIN_ROLE, organization_staff: false },
                { user_id: 'max', workspace_id: WS, role: 'member', role_id: MANAGER_ROLE, organization_staff: false },
                { user_id: 'sam', workspace_id: WS, role: 'member', role_id: CUSTOM_ROLE, organization_staff: false },
            ],
            workspace_invitations: [{ id: 'inv', workspace_id: WS, role: 'member', role_id: CUSTOM_ROLE }],
        },
        { workspace_roles: () => ({ default_key: null, template_id: null, created_at: '2026-12-17T11:00:00Z' }) },
    )
})

function contextOf(userId: string, roleId: string, permissions: readonly PermissionKey[]): WorkspaceContext {
    return { userId, roleId, permissions: new Set(permissions), role: roleId === ADMIN_ROLE ? 'admin' : 'member', workspace: { id: WS }, supabase: db.client } as unknown as WorkspaceContext
}

const admin = () => contextOf('ada', ADMIN_ROLE, PERMISSION_KEYS)
const manager = () => contextOf('max', MANAGER_ROLE, [...DEFAULT_ROLE_PERMISSIONS.manager, 'members.roles', 'members.manage'])

describe('writing a role', () => {
    it('creates a role with the permissions its author holds', async () => {
        const result = await createRole(manager(), '  Support  team ', ['brain.read', 'coworkers.use'])
        expect(result).toMatchObject({ ok: true, role: { kind: 'custom', name: 'Support team' } })
        expect(mocks.recordAudit).toHaveBeenCalledWith(WS, { kind: 'member', userId: 'max' }, expect.objectContaining({ action: 'roleCreated', target: 'Support team' }))
    })

    it('never lets someone write a permission they do not hold', async () => {
        await expect(createRole(manager(), 'Payers', ['workspace.billing'])).resolves.toMatchObject({ ok: false, code: 'missingPermission' })
        await expect(setRolePermissions(manager(), CUSTOM_ROLE, ['brain.read', 'ai.providers'])).resolves.toMatchObject({ ok: false, code: 'missingPermission' })
        await expect(setRolePermissions(admin(), CUSTOM_ROLE, ['brain.read', 'ai.providers'])).resolves.toEqual({ ok: true })
    })

    it('refuses a name another role already has, and an empty one', async () => {
        await expect(createRole(admin(), 'sales', [])).resolves.toMatchObject({ ok: false, code: 'roleNameTaken' })
        await expect(createRole(admin(), 'Manager', [])).resolves.toMatchObject({ ok: false, code: 'roleNameTaken' })
        await expect(createRole(admin(), '   ', [])).resolves.toMatchObject({ ok: false, code: 'roleNameInvalid' })
    })

    it('keeps Admin locked', async () => {
        await expect(setRolePermissions(admin(), ADMIN_ROLE, [])).resolves.toMatchObject({ ok: false, code: 'roleLocked' })
    })

    it('resets a default role to what the app gives it', async () => {
        db.rows('workspace_roles').find(row => row.id === MEMBER_ROLE)!.permissions = ['brain.read']
        await expect(resetRole(admin(), MEMBER_ROLE)).resolves.toEqual({ ok: true })
        expect(db.rows('workspace_roles').find(row => row.id === MEMBER_ROLE)!.permissions).toEqual([...DEFAULT_ROLE_PERMISSIONS.member])
    })
})

describe('two editors at once', () => {
    it("keeps what another editor changed since the page was read, and applies this one's change", async () => {
        db.rows('workspace_roles').find(row => row.id === CUSTOM_ROLE)!.permissions = ['brain.read', 'ai.providers']
        await expect(setRolePermissions(admin(), CUSTOM_ROLE, ['brain.read', 'brain.edit'], ['brain.read'])).resolves.toEqual({ ok: true })
        expect(db.rows('workspace_roles').find(row => row.id === CUSTOM_ROLE)!.permissions).toEqual(['brain.read', 'ai.providers', 'brain.edit'])
    })
})

describe('deleting a role', () => {
    it('gives its members and invitations the replacement, then deletes it', async () => {
        await expect(deleteRole(admin(), CUSTOM_ROLE, MEMBER_ROLE)).resolves.toEqual({ ok: true })
        expect(db.rows('workspace_members').find(row => row.user_id === 'sam')!.role_id).toBe(MEMBER_ROLE)
        expect(db.rows('workspace_invitations')[0].role_id).toBe(MEMBER_ROLE)
        expect(db.rows('workspace_roles').some(row => row.id === CUSTOM_ROLE)).toBe(false)
    })

    it('deletes a role nobody holds without asking for a replacement', async () => {
        db.rows('workspace_members').find(row => row.user_id === 'sam')!.role_id = MEMBER_ROLE
        await expect(deleteRole(admin(), CUSTOM_ROLE, null)).resolves.toEqual({ ok: true })
        expect(db.rows('workspace_roles').some(row => row.id === CUSTOM_ROLE)).toBe(false)
    })

    it('deletes only a role the workspace wrote', async () => {
        await expect(deleteRole(admin(), MANAGER_ROLE, MEMBER_ROLE)).resolves.toMatchObject({ ok: false, code: 'roleNotDeletable' })
    })

    it('never hands Admin to its members from someone who is not Admin', async () => {
        await expect(deleteRole(manager(), CUSTOM_ROLE, ADMIN_ROLE)).resolves.toMatchObject({ ok: false, code: 'roleReplacementInvalid' })
    })
})

describe('giving a role', () => {
    it('gives a role and tells the audit log and the webhooks', async () => {
        await expect(assignMemberRole(admin(), 'sam', MANAGER_ROLE)).resolves.toEqual({ ok: true })
        expect(db.rows('workspace_members').find(row => row.user_id === 'sam')!.role_id).toBe(MANAGER_ROLE)
        expect(mocks.recordAudit).toHaveBeenCalledWith(WS, { kind: 'member', userId: 'ada' }, expect.objectContaining({ action: 'roleChanged', before: 'Sales', after: 'Manager' }))
        expect(mocks.emitMemberEvent).toHaveBeenCalledWith(WS, 'member.roleChanged', expect.objectContaining({ id: 'sam', role: 'member' }))
    })

    it('never changes one own role', async () => {
        await expect(assignMemberRole(admin(), 'ada', MEMBER_ROLE)).resolves.toMatchObject({ ok: false, code: 'cannotChangeOwnRole' })
    })

    it('leaves Admin to Admins, and nothing wider than one holds', async () => {
        await expect(assignMemberRole(manager(), 'sam', ADMIN_ROLE)).resolves.toMatchObject({ ok: false, code: 'adminOnlyAdminRole' })
        await expect(assignMemberRole(manager(), 'ada', MEMBER_ROLE)).resolves.toMatchObject({ ok: false, code: 'adminOnlyAdminRole' })
        await expect(assignMemberRole(manager(), 'sam', MEMBER_ROLE)).resolves.toEqual({ ok: true })
        db.rows('workspace_roles').find(row => row.id === CUSTOM_ROLE)!.permissions = ['workspace.billing']
        await expect(assignMemberRole(manager(), 'sam', CUSTOM_ROLE)).resolves.toMatchObject({ ok: false, code: 'missingPermission' })
    })

    it('keeps the workspace an Admin', async () => {
        db.rows('workspace_members').push({ user_id: 'zoe', workspace_id: WS, role: 'admin', role_id: ADMIN_ROLE, organization_staff: false })
        const zoe = contextOf('zoe', ADMIN_ROLE, PERMISSION_KEYS)
        await expect(assignMemberRole(zoe, 'ada', MEMBER_ROLE)).resolves.toEqual({ ok: true })
        await expect(assignMemberRole(admin(), 'zoe', MEMBER_ROLE)).resolves.toMatchObject({ ok: false, code: 'needsAdmin' })
    })

    it("lets the workspace's organization give any role as its Admin, signed by it, and still keeps an Admin", async () => {
        const organization = adminEditor(db.client, WS, { kind: 'organization' })
        await expect(assignMemberRoleAs(organization, 'sam', ADMIN_ROLE)).resolves.toEqual({ ok: true })
        expect(mocks.recordAudit).toHaveBeenCalledWith(WS, { kind: 'organization' }, expect.objectContaining({ action: 'roleChanged', after: 'Admin' }))
        await expect(assignMemberRoleAs(organization, 'sam', MEMBER_ROLE)).resolves.toEqual({ ok: true })
        await expect(assignMemberRoleAs(organization, 'ada', MEMBER_ROLE)).resolves.toMatchObject({ ok: false, code: 'needsAdmin' })
    })
})

describe('naming a role', () => {
    it('reads an id, the legacy admin and member, and the id of the organization role it was pushed from', async () => {
        db.rows('workspace_roles').push(role('role-pushed', 'organization', { name: 'Support', template_id: 'template-1' }))
        await expect(resolveWorkspaceRole(db.client, WS, CUSTOM_ROLE)).resolves.toMatchObject({ id: CUSTOM_ROLE })
        await expect(resolveWorkspaceRole(db.client, WS, 'admin')).resolves.toMatchObject({ id: ADMIN_ROLE })
        await expect(resolveWorkspaceRole(db.client, WS, 'member')).resolves.toMatchObject({ id: MEMBER_ROLE })
        await expect(resolveWorkspaceRole(db.client, WS, 'template-1')).resolves.toMatchObject({ id: 'role-pushed' })
        await expect(resolveWorkspaceRole(db.client, WS, 'nope')).resolves.toBeNull()
    })
})
