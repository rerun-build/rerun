'use client'

import type { WorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { DisabledWithReason } from '@/components/layout/workspace-menu/DisabledWithReason'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { CreditCardIcon, ExternalLinkIcon, UserPlus } from '@/lib/icons'
import { useBillingStore } from '@/stores/billing.store'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

// A managed workspace pays its organization, on the page the organization names.
export function WorkspaceMenuBilling({ manager, sandbox, workspaceAdmin, billingFeature, canRefer }: { manager: WorkspaceManager | null; sandbox: boolean; workspaceAdmin: boolean; billingFeature: boolean; canRefer: boolean }) {
    const t = useTranslations('layout.workspaceMenu')
    const openBilling = useBillingStore(s => s.openBilling)
    const managed = manager !== null
    return (
        <>
            {BILLING_ENABLED && !managed && !sandbox && (
                <DisabledWithReason allowed={workspaceAdmin} reason={t('adminOnly.billing')}>
                    <DropdownMenuItem disabled={!workspaceAdmin} onSelect={() => openBilling()} className="gap-2 text-muted-foreground">
                        <CreditCardIcon className="size-4" />
                        {t('billing')}
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {billingFeature && manager?.billingUrl && (
                <DisabledWithReason allowed={workspaceAdmin} reason={t('adminOnly.billing')}>
                    <DropdownMenuItem asChild disabled={!workspaceAdmin} className="w-full gap-2 text-muted-foreground">
                        <a href={workspaceAdmin ? manager.billingUrl : undefined} target="_blank" rel="noopener noreferrer">
                            <CreditCardIcon className="size-4" />
                            {t('billing')}
                            <ExternalLinkIcon className="ms-auto size-3.5" />
                        </a>
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
            {canRefer && (
                <DisabledWithReason allowed={workspaceAdmin} reason={t('adminOnly.billing')}>
                    <DropdownMenuItem disabled={!workspaceAdmin} onSelect={() => openBilling('referrals', 'invite_friends')} className="gap-2 text-muted-foreground">
                        <UserPlus className="size-4" />
                        {t('inviteFriends')}
                        <Badge size="xs" tone="green" className="ms-auto">
                            {t('freeMonth')}
                        </Badge>
                    </DropdownMenuItem>
                </DisabledWithReason>
            )}
        </>
    )
}
