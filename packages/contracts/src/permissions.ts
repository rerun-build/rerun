import type { WorkspaceFeature, WorkspaceFeatures } from './workspace-features.js'

// A permission is the only thing the hub checks: a role is a name over a set of them, and every
// member holds exactly one role. A workspace permission holds anywhere in the workspace; a Box
// permission is used inside one Box and asks for a level of access to it (`boxLevel`). The role says
// what, the Box says where: being named `manage` on a Box never widens a role.
//
// `tier` places a permission on the one ladder every group shares (1 read, 2 write, 3 manage), so the
// Roles page sets a group a rung at a time. The code never reads it: it checks keys.
//
// `features` are the organization's switches that cap it: with all of them off, nobody holds it. The
// hub still checks the exact feature of each action, as it did before roles.

export type PermissionTier = 1 | 2 | 3
export type BoxLevel = 'use' | 'manage'

type PermissionShape = { key: string; tier: PermissionTier; boxLevel?: BoxLevel; features?: readonly WorkspaceFeature[] }

export const PERMISSION_GROUPS = [
    {
        id: 'coworkers',
        permissions: [
            { key: 'coworkers.use', tier: 1, boxLevel: 'use' },
            { key: 'coworkers.create', tier: 2, boxLevel: 'manage', features: ['createCoworkers'] },
            { key: 'coworkers.edit', tier: 2, boxLevel: 'manage' },
            { key: 'coworkers.delete', tier: 3, boxLevel: 'manage' },
            { key: 'coworkers.share', tier: 3, boxLevel: 'manage', features: ['shareLinks'] },
        ],
    },
    {
        id: 'conversations',
        permissions: [{ key: 'conversations.answer', tier: 2, boxLevel: 'use' }],
    },
    {
        id: 'chiefOfStaff',
        permissions: [
            { key: 'chiefOfStaff.use', tier: 1, features: ['chiefOfStaff'] },
            { key: 'chiefOfStaff.configure', tier: 3 },
        ],
    },
    {
        id: 'boxes',
        permissions: [
            { key: 'boxes.seeAll', tier: 1 },
            { key: 'boxes.create', tier: 2, features: ['createCoworkers'] },
            { key: 'boxes.delete', tier: 3, boxLevel: 'manage' },
            { key: 'boxes.manageAll', tier: 3 },
            { key: 'boxes.access', tier: 3 },
        ],
    },
    {
        id: 'brain',
        permissions: [
            { key: 'brain.read', tier: 1, features: ['brain'] },
            { key: 'brain.edit', tier: 2, features: ['brain'] },
            { key: 'brain.approve', tier: 3, features: ['brain'] },
        ],
    },
    {
        id: 'apps',
        permissions: [
            { key: 'apps.connect', tier: 2, boxLevel: 'manage', features: ['connectApps', 'vault'] },
            { key: 'apps.manageShared', tier: 3, features: ['vault'] },
            { key: 'apps.paid', tier: 3 },
        ],
    },
    {
        id: 'publishing',
        permissions: [
            { key: 'publishing.workspace', tier: 2, boxLevel: 'use', features: ['publish'] },
            { key: 'publishing.public', tier: 3, features: ['publish'] },
        ],
    },
    {
        id: 'computers',
        permissions: [
            { key: 'computers.use', tier: 1, boxLevel: 'use', features: ['computer'] },
            { key: 'computers.manage', tier: 3, features: ['computer'] },
        ],
    },
    {
        id: 'ai',
        permissions: [
            { key: 'ai.providers', tier: 3, features: ['aiProviders'] },
            { key: 'ai.routing', tier: 3, features: ['modelPicker'] },
        ],
    },
    {
        id: 'members',
        permissions: [
            { key: 'members.invite', tier: 2, features: ['inviteMembers'] },
            { key: 'members.manage', tier: 3 },
            { key: 'members.roles', tier: 3 },
        ],
    },
    {
        id: 'workspace',
        permissions: [
            { key: 'workspace.usage', tier: 1, features: ['usage'] },
            { key: 'workspace.audit', tier: 3, features: ['auditLog'] },
            { key: 'workspace.settings', tier: 3 },
            { key: 'workspace.machine', tier: 3 },
            { key: 'workspace.developers', tier: 3, features: ['apiKeys', 'webhooks'] },
            { key: 'workspace.billing', tier: 3, features: ['billing'] },
        ],
    },
] as const satisfies readonly { id: string; permissions: readonly PermissionShape[] }[]

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number]
export type PermissionGroupId = PermissionGroup['id']
export type PermissionKey = PermissionGroup['permissions'][number]['key']
export type PermissionDefinition = PermissionShape & { key: PermissionKey }

export const PERMISSIONS: readonly PermissionDefinition[] = PERMISSION_GROUPS.flatMap(group => group.permissions as readonly PermissionDefinition[])
export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSIONS.map(permission => permission.key)

const BY_KEY = new Map<string, PermissionDefinition>(PERMISSIONS.map(permission => [permission.key, permission]))

export function isPermissionKey(value: unknown): value is PermissionKey {
    return typeof value === 'string' && BY_KEY.has(value)
}

export function permissionDefinition(key: PermissionKey): PermissionDefinition {
    return BY_KEY.get(key)!
}

// The Box access a permission asks for, null for a workspace permission.
export function permissionBoxLevel(key: PermissionKey): BoxLevel | null {
    return permissionDefinition(key).boxLevel ?? null
}

// What a stored list holds that the catalog still knows, without repeats: a key retired from the
// catalog is dropped on read rather than kept as a grant nobody checks.
export function readPermissionKeys(stored: unknown): PermissionKey[] {
    if (!Array.isArray(stored)) return []
    return [...new Set(stored.filter(isPermissionKey))]
}

// `admin` holds every permission, present and future, and cannot change; a default role is named by the
// app and may be edited and reset; an organization's role is written in its console and locked here.
export const WORKSPACE_ROLE_KINDS = ['admin', 'default', 'custom', 'organization'] as const
export type WorkspaceRoleKind = (typeof WORKSPACE_ROLE_KINDS)[number]

export const DEFAULT_ROLE_KEYS = ['manager', 'member', 'viewer', 'billing'] as const

export const ROLE_NAME_MAX = 40
export type DefaultRoleKey = (typeof DEFAULT_ROLE_KEYS)[number]

export function isDefaultRoleKey(value: unknown): value is DefaultRoleKey {
    return typeof value === 'string' && (DEFAULT_ROLE_KEYS as readonly string[]).includes(value)
}

const BOX_MANAGE_PERMISSIONS: PermissionKey[] = ['coworkers.create', 'coworkers.edit', 'coworkers.delete', 'coworkers.share', 'boxes.delete', 'apps.connect']

// The lists the database seeds every workspace with (supabase/migrations/*_workspace_roles.sql): a test
// keeps them equal. `member` is today's member: the Box permissions of level `manage` it holds only work
// in the Boxes it manages, as before.
export const DEFAULT_ROLE_PERMISSIONS: Record<DefaultRoleKey, readonly PermissionKey[]> = {
    manager: [
        'coworkers.use',
        ...BOX_MANAGE_PERMISSIONS,
        'conversations.answer',
        'chiefOfStaff.use',
        'boxes.seeAll',
        'boxes.create',
        'boxes.manageAll',
        'boxes.access',
        'brain.read',
        'brain.edit',
        'brain.approve',
        'apps.manageShared',
        'publishing.workspace',
        'publishing.public',
        'computers.use',
        'computers.manage',
        'members.invite',
        'workspace.usage',
        'workspace.audit',
    ],
    member: ['coworkers.use', ...BOX_MANAGE_PERMISSIONS, 'conversations.answer', 'chiefOfStaff.use', 'boxes.create', 'brain.read', 'brain.edit', 'brain.approve', 'publishing.workspace', 'computers.use', 'workspace.usage'],
    viewer: ['brain.read', 'workspace.usage'],
    billing: ['workspace.usage', 'workspace.billing'],
}

// One role of a workspace, as its members page and its organization's console read it.
export type WorkspaceRoleEntry = { id: string; kind: WorkspaceRoleKind; defaultKey: DefaultRoleKey | null; name: string | null; permissions: PermissionKey[]; templateId: string | null }

export type RolePermissionSource = { kind: WorkspaceRoleKind; permissions: readonly string[] | null | undefined }

// The permissions a role grants, before the organization's switches.
export function rolePermissions(role: RolePermissionSource): ReadonlySet<PermissionKey> {
    if (role.kind === 'admin') return new Set(PERMISSION_KEYS)
    return new Set(readPermissionKeys(role.permissions))
}

// Whether the organization leaves a permission open in the workspace: one of its features at least. The
// make-up of a coworker (`coworkerConfig`) is not one of them: it caps the gestures that write it, where
// they are (agentConfigNeeds, TOOL_NEEDS), as before roles, not routines, names or models.
export function permissionOpen(features: WorkspaceFeatures, key: PermissionKey): boolean {
    const definition = permissionDefinition(key)
    return !definition.features || definition.features.some(feature => features[feature])
}

// effective(person, permission) = feature open AND the role holds it.
export function effectivePermissions(role: RolePermissionSource, features?: WorkspaceFeatures | null): ReadonlySet<PermissionKey> {
    const granted = rolePermissions(role)
    if (!features) return granted
    return new Set([...granted].filter(key => permissionOpen(features, key)))
}

export type BoxAccess = 'none' | 'use' | 'manage'
export type BoxVisibility = 'workspace' | 'restricted'
export type BoxScopeValue = 'all' | 'assigned'

const ACCESS_RANK: Record<BoxAccess, number> = { none: 0, use: 1, manage: 2 }

// access(person, box): `manage` with every Box in hand, else the person's own grant, else `use` where the
// role sees every Box or the Box is open to a member who reaches every open Box. visible_space_ids() and
// manageable_space_ids() hold the same in the database.
export function boxAccessOf({ permissions, grant, boxScope, visibility }: { permissions: ReadonlySet<PermissionKey>; grant: BoxLevel | null; boxScope: BoxScopeValue; visibility: BoxVisibility }): BoxAccess {
    if (permissions.has('boxes.manageAll')) return 'manage'
    if (grant) return grant
    if (permissions.has('boxes.seeAll')) return 'use'
    return boxScope === 'all' && visibility === 'workspace' ? 'use' : 'none'
}

export function accessReaches(access: BoxAccess, need: BoxLevel): boolean {
    return ACCESS_RANK[access] >= ACCESS_RANK[need]
}

// effective(person, permission, box): the role holds it, and for a Box permission the person's access to
// that Box reaches the level it asks for.
export function canInBox(permissions: ReadonlySet<PermissionKey>, key: PermissionKey, access: BoxAccess): boolean {
    if (!permissions.has(key)) return false
    const need = permissionBoxLevel(key)
    return need === null || accessReaches(access, need)
}

// No escalation: a role is given, or written, only with permissions the person already holds.
export function grantsWithin(held: ReadonlySet<PermissionKey>, wanted: Iterable<PermissionKey>): boolean {
    for (const key of wanted) if (!held.has(key)) return false
    return true
}

// The engine's own tools that do what the hub would check, with the permission each asks of the person
// behind a run: the engine leaves out of that run those the role lacks. A run nobody is behind (a
// routine, a trigger) keeps them, with the rights of its Box. The other coworkers' files are their
// make-up, read or written.
export const ENGINE_TOOL_PERMISSIONS = {
    shared_db_query: 'brain.read',
    shared_db_schema: 'brain.read',
    shared_db_execute: 'brain.edit',
    brain_search: 'brain.read',
    brain_read: 'brain.read',
    brain_proposals: 'brain.read',
    brain_write: 'brain.edit',
    brain_propose: 'brain.edit',
    brain_delete: 'brain.approve',
    brain_decide: 'brain.approve',
    skill_brain_list: 'brain.read',
    skill_brain_join: 'brain.approve',
    skill_share: 'brain.approve',
    agent_files_read: 'coworkers.edit',
    agent_files_list: 'coworkers.edit',
    agent_files_search: 'coworkers.edit',
    agent_files_write: 'coworkers.edit',
    agent_files_edit: 'coworkers.edit',
    schedule_create: 'coworkers.edit',
    schedule_update: 'coworkers.edit',
    schedule_edit: 'coworkers.edit',
    schedule_delete: 'coworkers.edit',
    trigger_create: 'coworkers.edit',
    trigger_edit: 'coworkers.edit',
    trigger_update: 'coworkers.edit',
    trigger_rotate_token: 'coworkers.edit',
    trigger_delete: 'coworkers.edit',
    create_agent: 'coworkers.create',
    mcp_remove: 'apps.connect',
    login_create: 'apps.connect',
    login_discard: 'apps.connect',
} as const satisfies Record<string, PermissionKey>

const OWN_AUTOMATION_TOOL = /^(schedule|trigger)_/

// The engine tools a person holding these permissions may not be offered. On the Chief of Staff, its own
// routines and triggers also ask what managing it asks (`chiefOfStaff.configure`), as the hub does;
// the other coworkers' files stay with `coworkers.edit`.
export function engineToolsDenied(permissions: ReadonlySet<string>, { foreman = false }: { foreman?: boolean } = {}): string[] {
    const denied = (tool: string, key: PermissionKey) => !permissions.has(key) || (foreman && OWN_AUTOMATION_TOOL.test(tool) && !permissions.has('chiefOfStaff.configure'))
    return Object.entries(ENGINE_TOOL_PERMISSIONS).flatMap(([tool, key]) => (denied(tool, key) ? [tool] : []))
}

// The public APIs and the mobile builds already installed read a member's role as `admin` or `member`:
// any other role reads as `member`, so nobody is shown a power they lack.
export function legacyRoleOf(kind: WorkspaceRoleKind): 'admin' | 'member' {
    return kind === 'admin' ? 'admin' : 'member'
}
