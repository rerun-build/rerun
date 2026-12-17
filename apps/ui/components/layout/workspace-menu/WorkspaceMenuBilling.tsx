'use client'

import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/hooks/useBoxAccess'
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
            <DropdownMenuItem disabled={!canBill} onSelect={() => openBilling('referrals', 'invite_friends')} className="gap-2 text-muted-foreground">
                <UserPlus className="size-4" />
                {t('inviteFriends')}
                <Badge size="xs" tone="green" className="ms-auto">
                    {t('freeMonth')}
                </Badge>
            </DropdownMenuItem>
        </DisabledWithReason>
    )
}
