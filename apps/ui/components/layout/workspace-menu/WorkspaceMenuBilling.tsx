'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useCan'
import { UserPlus } from '@/lib/icons'
import { useBillingStore } from '@/stores/billing.store'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

// Billing itself is an entry of the Settings dialog: the menu keeps the offer to invite friends.
export function WorkspaceMenuBilling({ canRefer }: { canRefer: boolean }) {
    const t = useTranslations('layout.workspaceMenu')
    const canBill = useCan('workspace.billing')
    const openBilling = useBillingStore(s => s.openBilling)
    if (!canRefer) return null
    return (
        <DisabledWithReason allowed={canBill} reason={t('adminOnly.billing')}>
            <DropdownMenuItem disabled={!canBill} onSelect={() => openBilling('referrals', 'invite_friends')} className={MENU_ROW}>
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
