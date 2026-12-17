'use client'

import type { Role } from '@/components/settings/roles/permission-catalog'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

export function RoleKindBadge({ role }: { role: Role }) {
    const t = useTranslations('dialogs.roles')
    if (role.kind === 'custom')
        return (
            <Badge size="xs" tone="white">
                {t('kind.custom')}
            </Badge>
        )
    if (role.kind === 'organization' && role.organizationName)
        return (
            <Badge size="xs" tone="brand">
                {role.organizationName}
            </Badge>
        )
    return null
}
