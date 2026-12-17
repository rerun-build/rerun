'use client'

import { useTranslations } from 'next-intl'

import type { Role } from '@/components/settings/roles/permission-catalog'
import { useSession } from '@/supabase/session/SessionProvider'

// Which roles the viewer may give, as the server holds it (roles.service.ts canGive): an Admin gives
// every one, nobody else gives Admin nor a role wider than their own. The viewer's Admin is read off the
// session: the organization's team holds it without being listed among the members.
export function useGivableRole(roles: readonly Role[]): { viewerIsAdmin: boolean; givable: (role: Role) => string | undefined } {
    const t = useTranslations('dialogs.members')
    const { permissions, roleId } = useSession()
    const viewerIsAdmin = roles.find(role => role.id === roleId)?.kind === 'admin'
    const givable = (role: Role): string | undefined => {
        if (viewerIsAdmin) return undefined
        if (role.kind === 'admin') return t('adminGivesAdmin')
        return role.permissions.every(key => permissions?.has(key)) ? undefined : t('roleTooWide')
    }
    return { viewerIsAdmin, givable }
}
