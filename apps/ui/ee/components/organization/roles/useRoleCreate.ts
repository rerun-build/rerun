'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

import { createOrganizationRoleAction } from '@/ee/actions/organization-roles.actions'
import { consoleRolePath } from '@/ee/lib/organizations/console-routes'
import { useErrorText } from '@/hooks/useErrorText'

import type { useConsoleChange } from '../useConsoleChange'
import { roleInput, type NewRole } from './roles'

const START_EVENT = { frontDesk: 'front_desk', accountManager: 'account_manager', reviewer: 'reviewer', blank: 'blank' } as const

// A role just made opens on its page, ready to be given.
export function useRoleCreate(submit: ReturnType<typeof useConsoleChange>['submit']) {
    const t = useTranslations('organization.consoleRoles.done')
    const router = useRouter()
    const errorText = useErrorText()
    return async ({ name, permissions, from }: NewRole) => {
        const result = await submit(() => createOrganizationRoleAction(roleInput({ name, permissions })))
        if (!result.ok) return void toast.error(errorText(result))
        if (from === 'copy') track('org_role_duplicated', {})
        else track('org_role_created', { start: START_EVENT[from] })
        toast.success(t('created', { name }))
        router.push(consoleRolePath(result.roleId))
    }
}
