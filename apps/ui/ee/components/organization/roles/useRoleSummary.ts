import type { PermissionKey } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { groupLevel, PERMISSION_GROUPS, type PermissionGroup, type Tier } from '@/components/settings/roles/permission-catalog'

const PARTS_NAMED = 3
const VERBS = { 1: 'sees', 2: 'worksOn', 3: 'manages' } as const satisfies Record<Tier, string>

const heldLevel = (group: PermissionGroup, granted: ReadonlySet<PermissionKey>): Tier | 0 => {
    const level = groupLevel(group, granted)
    if (level === 'none') return 0
    return level === 'custom' ? 2 : level
}

// What a role can do, in a few words: the parts it reaches furthest into first.
export function useRoleSummary() {
    const t = useTranslations('organization.consoleRoles.summary')
    return (permissions: readonly PermissionKey[]) => {
        const granted = new Set(permissions)
        const held = PERMISSION_GROUPS.flatMap(group => {
            const level = heldLevel(group, granted)
            return level ? [{ id: group.id, level }] : []
        }).sort((a, b) => b.level - a.level)
        if (held.length === 0) return t('nothing')
        const parts = held.slice(0, PARTS_NAMED).map(({ id, level }) => t(`${VERBS[level]}.${id}`))
        if (held.length > PARTS_NAMED) parts.push(t('more', { count: held.length - PARTS_NAMED }))
        return parts.join(' · ')
    }
}
