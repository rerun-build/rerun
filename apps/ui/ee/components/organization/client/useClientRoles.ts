import type { Role } from '@/components/settings/roles/permission-catalog'
import { useRoleCopy } from '@/components/settings/roles/role-copy'

// What a workspace whose roles are not read yet offers: its legacy two.
const LEGACY_ROLES: Role[] = [
    { id: 'member', kind: 'default', defaultKey: 'member', permissions: [] },
    { id: 'admin', kind: 'admin', permissions: [] },
]

// `mine`: a role the agency wrote, given to all its clients.
export type GivableRole = { value: string; label: string; description: string; mine: boolean }

// Member first: the one a new invitation starts on.
export function useClientRoles(roles: Role[] | undefined) {
    const copy = useRoleCopy()
    const known = roles && roles.length > 0 ? roles : LEGACY_ROLES
    const ordered = [...known.filter(role => role.defaultKey === 'member'), ...known.filter(role => role.defaultKey !== 'member')]
    const adminId = known.find(role => role.kind === 'admin')?.id
    return {
        options: ordered.map((role): GivableRole => ({ value: role.id, label: copy.name(role), description: copy.summary(role), mine: role.kind === 'organization' })),
        isAdmin: (id: string | undefined) => id !== undefined && (id === adminId || id === 'admin'),
    }
}
