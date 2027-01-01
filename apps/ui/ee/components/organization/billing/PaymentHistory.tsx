'use client'

import { track } from '@rerun/analytics/client'
import type { OrganizationPaymentsPage } from '@rerun/contracts'
import { PanelSection, SkeletonPanelRows } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { PANEL_CARD } from '@/components/ui/panel-row'
import { ReadError } from '@/components/ui/read-error'
import { useActionRead } from '@/hooks/useActionRead'
import { ChevronDownIcon, ExternalLinkIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { PaymentRows, PaymentTable } from './PaymentRows'
import { usePaymentWords, type UpcomingPayment } from './usePaymentWords'

export type LoadPayments = (cursor: string | null) => Promise<OrganizationPaymentsPage>

type PaymentHistoryProps = {
    // What the plan charges changed: another version reads the history again.
    version: string
    upcoming: UpcomingPayment | null
    load: LoadPayments
    onPortal: () => void
}

export function PaymentHistory({ version, upcoming, load, onPortal }: PaymentHistoryProps) {
    const t = useTranslations('organization.billing.history')
    const tFailed = useTranslations('common.readFailed')
    const { data, error, retry, update } = useActionRead(version, () => load(null))
    const [loadingMore, setLoadingMore] = useState(false)

    const showMore = async () => {
        if (!data?.next || loadingMore) return
        track('org_billing_history_more', {})
        setLoadingMore(true)
        try {
            const after = data.next
            const page = await load(after)
            update(current => (current.next === after ? { payments: [...current.payments, ...page.payments], next: page.next } : current))
        } catch {
            toast.error(tFailed('title'))
        } finally {
            setLoadingMore(false)
        }
    }

    return (
        <PanelSection
            label={t('title')}
            description={t('line')}
            className="pt-2"
            aside={
                <Button size="xs" variant="ghost" onClick={onPortal} aria-label={t('allInStripe')}>
                    <span className="max-sm:hidden">{t('allInStripe')}</span>
                    <ExternalLinkIcon />
                </Button>
            }
        >
            {data ? (
                <>
                    <Payments page={data} upcoming={upcoming} />
                    {data.next && (
                        <Button size="sm" variant="ghost" loading={loadingMore} onClick={showMore} className="self-center text-muted-foreground">
                            {t('showMore')}
                            <ChevronDownIcon />
                        </Button>
                    )}
                </>
            ) : error ? (
                <ReadError error={error} onRetry={retry} />
            ) : (
                <SkeletonPanelRows rows={4} badge className="p-0" />
            )}
        </PanelSection>
    )
}

function Payments({ page: { payments }, upcoming }: { page: OrganizationPaymentsPage; upcoming: UpcomingPayment | null }) {
    const words = usePaymentWords()
    if (payments.length === 0 && !upcoming) return <p className={cn('p-4 text-sm text-muted-foreground', PANEL_CARD)}>{words.t('empty')}</p>
    return (
        <>
            <div className="@2xl:hidden">
                <PaymentRows payments={payments} upcoming={upcoming} words={words} />
            </div>
            <div className="@max-2xl:hidden">
                <PaymentTable payments={payments} upcoming={upcoming} words={words} />
            </div>
        </>
    )
}
