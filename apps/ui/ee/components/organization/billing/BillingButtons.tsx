'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { ExternalLinkIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import type { BillingActions, PortalFrom } from './types'
import type { StripeBilling } from './useBillingFacts'

const BESIDE_TEXT = 'shrink-0 self-start sm:self-auto'

export function usePortal({ onPortal }: Pick<BillingActions, 'onPortal'>) {
    return (from: PortalFrom) => {
        track('org_billing_portal_opened', { from })
        onPortal()
    }
}

// The refused invoice on Stripe's page, where another card may pay it. Without that page, the portal.
export function PayInvoiceButton({ billing, actions }: { billing: StripeBilling; actions: BillingActions }) {
    const t = useTranslations('organization.billingNotice')
    const openPortal = usePortal(actions)
    const label = t(billing.status === 'paymentDue' ? 'paymentDue.action' : 'past_due.action')
    if (!billing.invoiceUrl)
        return (
            <Button size="sm" className={BESIDE_TEXT} loading={actions.pending === 'portal'} onClick={() => openPortal('notice')}>
                {label}
            </Button>
        )
    return (
        <Button asChild size="sm" className={BESIDE_TEXT}>
            <a href={billing.invoiceUrl} target="_blank" rel="noopener noreferrer" onClick={() => track('org_billing_failed_payment_paid', { from: 'notice' })}>
                {label}
                <ExternalLinkIcon />
            </a>
        </Button>
    )
}

export function KeepButton({ actions, held }: { actions: BillingActions; held: WriteGuard }) {
    const t = useTranslations('organization.billing')
    return (
        <Button
            size="sm"
            className={BESIDE_TEXT}
            loading={actions.pending === 'keep'}
            onClick={held.guard(() => {
                track('org_billing_keep_clicked', {})
                actions.onKeep()
            })}
        >
            {t('keep')}
        </Button>
    )
}

// Reachable while its clients are stopped: subscribing again is what brings them back.
export function RenewButton({ actions, seats }: { actions: BillingActions; seats: number }) {
    const t = useTranslations('organization.billing')
    return (
        <Button
            size="sm"
            className={BESIDE_TEXT}
            loading={actions.pending === 'renew'}
            onClick={() => {
                track('org_billing_renew_clicked', {})
                actions.onRenew(seats)
            }}
        >
            {t('renew')}
        </Button>
    )
}
