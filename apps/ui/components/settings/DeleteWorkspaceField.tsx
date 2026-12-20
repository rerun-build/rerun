'use client'

import { useTranslations } from 'next-intl'

import { useWorkspaceDeletion } from '@/components/settings/useWorkspaceDeletion'
import { Button } from '@/components/ui/button'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { Trash2Icon } from '@/lib/icons'
import { useBillingStore } from '@/stores/billing.store'

// The last row of the General page: what goes with the workspace, and that the account and the others stay.
export function DeleteWorkspaceField({ workspaceName, onOpenBilling }: { workspaceName: string | null; onOpenBilling: () => void }) {
    const t = useTranslations('workspace.settings.delete')
    const openBilling = useBillingStore(state => state.openBilling)
    const { status, blockedReason, ask, dialog } = useWorkspaceDeletion(workspaceName)

    const action =
        status?.blocked === 'renews' ? (
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                    onOpenBilling()
                    openBilling()
                }}
            >
                {t('openBilling')}
            </Button>
        ) : (
            <TooltipDisabledReason reason={blockedReason}>
                <Button type="button" variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={!status || !!status.blocked} onClick={ask}>
                    {t('button')}
                </Button>
            </TooltipDisabledReason>
        )

    return (
        <>
            <PanelRow icon={Trash2Icon} title={t('title')} description={blockedReason ?? t('consequence')} actions={action} />
            {dialog}
        </>
    )
}
