'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useCan'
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
            <DropdownMenuItem disabled={!canManageMachine} onSelect={onOpenServers} className={MENU_ROW}>
                <DropdownMenuIcon pose="lift" className={MENU_ICON}>
                    <ServerIcon />
                </DropdownMenuIcon>
                {t('servers')}
            </DropdownMenuItem>
        </DisabledWithReason>
    )
}
