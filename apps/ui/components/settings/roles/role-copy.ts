'use client'

import type { Role } from '@/components/settings/roles/permission-catalog'
import { useTranslations } from 'next-intl'

// A default role speaks the person's language until someone renames it; a role someone wrote keeps the
// words they chose.
export function useRoleCopy() {
    const t = useTranslations('dialogs.roles')
    return {
        name: (role: Role) => {
            if (role.kind === 'admin') return t('defaults.admin.name')
            if (role.kind === 'default' && role.defaultKey && !role.name) return t(`defaults.${role.defaultKey}.name`)
            return role.name ?? ''
        },
        lockedReason: (role: Role) => {
            if (role.kind === 'admin') return t('locked.admin')
            if (role.kind === 'organization') return t('locked.organization', { organization: role.organizationName ?? '' })
            return undefined
        },
    }
}
