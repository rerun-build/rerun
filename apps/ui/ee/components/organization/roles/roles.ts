import { DEFAULT_ROLE_KEYS, DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, type OrganizationRoleTemplate, type OrganizationRoleTemplateInput, type PermissionKey } from '@rerun/contracts'

import { PERMISSION_GROUPS, type PermissionGroup, type Tier } from '@/components/settings/roles/permission-catalog'
import type { ClientPerson } from '@/ee/services/organization-people.service'

export const BUILT_IN_ROLES = ['admin', ...DEFAULT_ROLE_KEYS] as const
export type BuiltInRole = (typeof BUILT_IN_ROLES)[number]

export const isBuiltInRole = (ref: string): ref is BuiltInRole => (BUILT_IN_ROLES as readonly string[]).includes(ref)

export const builtInPermissions = (role: BuiltInRole): readonly PermissionKey[] => (role === 'admin' ? PERMISSION_KEYS : DEFAULT_ROLE_PERMISSIONS[role])

export const holdersOf = (people: ClientPerson[], ref: string) => people.filter(person => person.role.ref === ref)

// They only tell the roles apart, like the colour of a coworker.
const ROLE_COLORS = ['#2b9bf4', '#e935c1', '#00b862', '#ff8a00', '#14b8a6']
export const roleColor = (index: number) => ROLE_COLORS[index % ROLE_COLORS.length]

// Any change made here takes a role to every client, the ones an older version kept it from included.
export const roleInput = ({ name, permissions }: Pick<OrganizationRoleTemplate, 'name' | 'permissions'>): OrganizationRoleTemplateInput => ({ name, permissions, reach: { kind: 'all' } })

const upTo = (levels: Partial<Record<PermissionGroup['id'], Tier>>): PermissionKey[] => PERMISSION_GROUPS.flatMap(group => group.permissions.filter(permission => permission.tier <= (levels[group.id] ?? 0)).map(permission => permission.key))

// What a first role starts from.
export const ROLE_STARTS = {
    frontDesk: upTo({ coworkers: 2, conversations: 2, brain: 1, boxes: 1 }),
    accountManager: upTo({ coworkers: 3, conversations: 3, chiefOfStaff: 2, boxes: 2, brain: 3, apps: 2, publishing: 2, members: 1 }),
    reviewer: upTo({ coworkers: 1, conversations: 1, brain: 1 }),
    blank: [],
} satisfies Record<string, PermissionKey[]>
export type RoleStart = keyof typeof ROLE_STARTS

export type NewRole = { name: string; permissions: PermissionKey[]; from: RoleStart | 'copy' }
