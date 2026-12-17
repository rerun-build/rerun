'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useBoxAccess'
import { ServerIcon } from '@/lib/icons'
import { SERVERS_ENABLED } from '@rerun/cloud/servers'
import { useTranslations } from 'next-intl'

// The API keys and the webhooks are a page of the Settings dialog: only the servers the coworkers
// reach stay in the menu.
export function WorkspaceMenuDeveloper({ onOpenServers }: { onOpenServers: () => void }) {
    const t = useTranslations('layout.workspaceMenu')
    const canManageMachine = useCan('workspace.machine')
    if (!SERVERS_ENABLED) return null
    return (
        <DisabledWithReason allowed={canManageMachine} reason={t('adminOnly.servers')}>
            <DropdownMenuItem disabled={!canManageMachine} onSelect={onOpenServers} className="gap-2 text-muted-foreground">
                <ServerIcon className="size-4" />
                {t('servers')}
            </DropdownMenuItem>
        </DisabledWithReason>
    )
}
