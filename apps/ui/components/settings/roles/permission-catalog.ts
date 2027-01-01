import { PERMISSION_GROUPS, type DefaultRoleKey, type PermissionDefinition, type PermissionGroup, type PermissionGroupId, type PermissionKey, type PermissionTier, type WorkspaceRoleKind } from '@rerun/contracts'
import { BoxIcon, BrainIcon, BriefcaseIcon, CpuIcon, KeyIcon, MessageSquareIcon, MonitorIcon, Settings2Icon, Share2Icon, UserRoundIcon, UsersIcon } from '@/lib/icons'
import type { ComponentType } from 'react'

export { PERMISSION_GROUPS, type PermissionGroup, type PermissionKey }

export type Tier = PermissionTier
export const TIER_NAMES = { 1: 'read', 2: 'write', 3: 'manage' } as const satisfies Record<Tier, string>

export const GROUP_ICONS: Record<PermissionGroupId, ComponentType<{ className?: string }>> = {
    coworkers: UserRoundIcon,
    conversations: MessageSquareIcon,
    chiefOfStaff: BriefcaseIcon,
    boxes: BoxIcon,
    brain: BrainIcon,
    apps: KeyIcon,
    publishing: Share2Icon,
    computers: MonitorIcon,
    ai: CpuIcon,
    members: UsersIcon,
    workspace: Settings2Icon,
}

export type Role = {
    id: string
    kind: WorkspaceRoleKind
    // A default role is named by the app in the person's language until someone renames it; the others
    // by whoever wrote them.
    defaultKey?: DefaultRoleKey | null
    name?: string | null
    organizationName?: string
    permissions: PermissionKey[]
}

export type RoleMember = { id: string; name: string; email: string; photo?: string | null; roleId: string | null }

export function isLockedRole(role: Role): boolean {
    return role.kind === 'admin' || role.kind === 'organization'
}

// The permissions a group's rungs are read on: the whole group, or the part the organization leaves open.
export type RungGroup = { permissions: readonly PermissionDefinition[] }

// The level a role holds on a group: the highest rung whose permissions it holds exactly, `none` when
// it holds none of them, `custom` when its set matches no rung.
export function groupLevel(group: RungGroup, granted: ReadonlySet<PermissionKey>): Tier | 'none' | 'custom' {
    const held = group.permissions.filter(permission => granted.has(permission.key))
    if (held.length === 0) return 'none'
    for (const tier of levelTiers(group)) {
        const rung = group.permissions.filter(permission => permission.tier <= tier)
        if (rung.length === held.length && rung.every(permission => granted.has(permission.key))) return tier
    }
    return 'custom'
}

// The rungs a group has: a group with nothing to read starts at write.
export function levelTiers(group: RungGroup): Tier[] {
    return [...new Set<Tier>(group.permissions.map(permission => permission.tier))].sort((a, b) => a - b)
}

// One click climbs a rung, and past the top goes back to none. A hand-made set climbs to the first
// rung that holds all of it.
export function nextGroupLevel(group: RungGroup, granted: ReadonlySet<PermissionKey>): Tier | 'none' {
    const tiers = levelTiers(group)
    const level = groupLevel(group, granted)
    if (level === 'none') return tiers[0]
    if (level === 'custom') return heldTier(group, granted)
    return tiers.find(tier => tier > level) ?? 'none'
}

// The highest rung a role reaches into, whole or not.
export function heldTier(group: RungGroup, granted: ReadonlySet<PermissionKey>): Tier {
    return Math.max(...group.permissions.filter(permission => granted.has(permission.key)).map(permission => permission.tier)) as Tier
}

// The permissions of a role once a group is set to a rung: the others of the role stay as they are.
export function withGroupLevel(permissions: PermissionKey[], group: RungGroup, level: Tier | 'none'): PermissionKey[] {
    const inGroup = new Set<PermissionKey>(group.permissions.map(permission => permission.key))
    const kept = permissions.filter(key => !inGroup.has(key))
    if (level === 'none') return kept
    return [...kept, ...group.permissions.filter(permission => permission.tier <= level).map(permission => permission.key)]
}

export function withPermission(permissions: PermissionKey[], key: PermissionKey, on: boolean): PermissionKey[] {
    const rest = permissions.filter(held => held !== key)
    return on ? [...rest, key] : rest
}
