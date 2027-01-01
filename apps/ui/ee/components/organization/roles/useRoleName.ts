import type { OrganizationRoleTemplate } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import type { HeldRole } from '@/ee/services/organization-people.service'

import { isBuiltInRole } from './roles'

// A role someone holds: the agency's own by the name it has now, a built-in one in the person's language unless the
// client renamed it.
export function useRoleName(roles: OrganizationRoleTemplate[]) {
    const t = useTranslations('dialogs.roles.defaults')
    return ({ ref, name }: HeldRole) => roles.find(role => role.id === ref)?.name ?? name ?? (isBuiltInRole(ref) ? t(`${ref}.name`) : '')
}
