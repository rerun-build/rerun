'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useCan'
import { UserPlus } from '@/lib/icons'
import { useSettingsStore } from '@/stores/settings.store'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

// Billing itself is an entry of Settings: the menu keeps the offer to invite friends, a page of My account.
export function WorkspaceMenuBilling({ canRefer }: { canRefer: boolean }) {
    const t = useTranslations('layout.workspaceMenu')
    const canBill = useCan('workspace.billing')
    const openSettings = useSettingsStore(s => s.openSettings)
    if (!canRefer) return null
    return (
        <DisabledWithReason allowed={canBill} reason={t('adminOnly.billing')}>
            <DropdownMenuItem disabled={!canBill} onSelect={() => openSettings('invite')} className={MENU_ROW}>
                <DropdownMenuIcon pose="nudge" className={MENU_ICON}>
                    <UserPlus />
                </DropdownMenuIcon>
                {t('inviteFriends')}
                <Badge size="xs" tone="green" className="ms-auto">
                    {t('freeMonth')}
                </Badge>
            </DropdownMenuItem>
        </DisabledWithReason>
    )
}
