'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { openOrganizationWorkspaceAction } from '@/ee/actions/organization.actions'
import { enterActiveWorkspace } from '@/lib/workspace/workspace-switch'

import { attempt } from './attempt'
import type { ConsoleWorkspace } from './types'
import type { useConsoleChange } from './useConsoleChange'

const SLOW_OPENING_MS = 5_000

// Goes into a client's workspace, at the address of its organization when this one does not open it.
export function useOpenClient<Change extends string>(run: ReturnType<typeof useConsoleChange<Change>>['run'], from: 'list' | 'client' | 'templates' | 'new_client', changeOf: (id: number) => Change) {
    const t = useTranslations('organization.workspaces')
    return ({ id, name }: Pick<ConsoleWorkspace, 'id' | 'name'>) => {
        let elsewhere: string | undefined
        const toastId = `opening-${id}`
        const opening = async () => {
            const slow = setTimeout(() => {
                toast.loading(t('opening', { name }), { id: toastId })
                track('console_client_opening_slow', { from })
            }, SLOW_OPENING_MS)
            const result = await attempt(() => openOrganizationWorkspaceAction(id))
            clearTimeout(slow)
            toast.dismiss(toastId)
            if (result.ok) elsewhere = result.url
            return result
        }
        return run(changeOf(id), opening, { leave: () => (elsewhere ? window.location.assign(elsewhere) : enterActiveWorkspace(id)) })
    }
}
