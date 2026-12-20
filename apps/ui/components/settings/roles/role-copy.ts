'use client'

import { PERMISSION_GROUPS, type Role } from '@/components/settings/roles/permission-catalog'
import { DEFAULT_ROLE_PERMISSIONS } from '@rerun/contracts'
import { formatList } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

// A default role still holding what it came with keeps the app's line; once someone changes it, the line
// says the groups it now reaches, so it never tells more than the role gives.
function keepsDefaults(role: Role): boolean {
    if (role.kind !== 'default' || !role.defaultKey) return false
    const defaults = DEFAULT_ROLE_PERMISSIONS[role.defaultKey]
    return defaults.length === role.permissions.length && defaults.every(key => role.permissions.includes(key))
}

// A default role speaks the person's language until someone renames it; a role someone wrote keeps the
// words they chose.
export function useRoleCopy() {
    const t = useTranslations('dialogs.roles')
    const groups = useTranslations('dialogs.roles.groups')
    const locale = useLocale()
    return {
        name: (role: Role) => {
            if (role.kind === 'admin') return t('defaults.admin.name')
            if (role.kind === 'default' && role.defaultKey && !role.name) return t(`defaults.${role.defaultKey}.name`)
            return role.name ?? ''
        },
        summary: (role: Role) => {
            if (role.kind === 'admin') return t('defaults.admin.summary')
            if (keepsDefaults(role) && role.defaultKey) return t(`defaults.${role.defaultKey}.summary`)
            const reached = PERMISSION_GROUPS.filter(group => group.permissions.some(permission => role.permissions.includes(permission.key))).map(group => groups(group.id))
            return reached.length ? t('summaryGroups', { groups: formatList(reached, locale) }) : t('summaryNothing')
        },
        lockedReason: (role: Role) => {
            if (role.kind === 'admin') return t('locked.admin')
            if (role.kind === 'organization') return t('locked.organization', { organization: role.organizationName ?? '' })
            return undefined
        },
    }
}
