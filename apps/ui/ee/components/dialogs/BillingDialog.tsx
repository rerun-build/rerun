'use client'

import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { useCan } from '@/hooks/useCan'
import { CreditCardIcon } from '@/lib/icons'
import { useCreditCheckoutReturn } from '@/ee/lib/billing/useCreditCheckoutReturn'
import { useBillingStore } from '@/stores/billing.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useSession } from '@/supabase/session/SessionProvider'

import { ManagedCreditDialog } from './billing/ManagedCreditDialog'

// Every openBilling() lands here. An admin of a workspace that pays Rerun is sent to the Billing page
// of Settings, with what the request highlights. The others get a dialog: a workspace an
// organization runs sees its credit, a member is told billing is an admin's.
export function BillingDialog() {
    const { workspace, role } = useSession()
    const canPay = useCan('workspace.billing')
    const manager = useWorkspaceManager()
    const open = useBillingStore(s => s.open)
    const setOpen = useBillingStore(s => s.setOpen)
    useCreditCheckoutReturn()

    const onPage = !manager && !!workspace && !!role && canPay

    useEffect(() => {
        if (!open || !onPage) return
        useBillingStore.getState().handOff()
        useSettingsStore.getState().openSettings('billing')
    }, [open, onPage])

    return (
        <Dialog open={open && !onPage} onOpenChange={setOpen}>
            {manager ? <ManagedCreditDialog manager={manager} canPause={canPay} /> : role && !canPay ? <AdminOnlyShell onClose={() => setOpen(false)} /> : null}
        </Dialog>
    )
}

// Every upgrade, top-up and trial button of the app lands here, so a member is told once, in place,
// rather than refused by the server after a click.
function AdminOnlyShell({ onClose }: { onClose: () => void }) {
    const t = useTranslations('billing.dialog')
    return (
        <DialogContent aria-describedby={undefined} className="bg-popover sm:max-w-md">
            <DialogTitle className="sr-only">{t('title')}</DialogTitle>
            <EmptyState
                icon={CreditCardIcon}
                title={t('adminOnly.title')}
                description={t('adminOnly.description')}
                action={
                    <Button size="sm" variant="outline" onClick={onClose}>
                        {t('adminOnly.gotIt')}
                    </Button>
                }
            />
        </DialogContent>
    )
}
