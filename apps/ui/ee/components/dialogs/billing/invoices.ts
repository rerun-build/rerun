'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { listInvoicesAction } from '@/ee/actions/billing.actions'
import type { InvoiceSummary } from '@/ee/services/billing'

// The workspace's invoices, newest first: null until they are in, empty when the read failed. A new
// `reload` reads them again, after a payment.
export function useInvoices(reload = 0): InvoiceSummary[] | null {
    const t = useTranslations('billing.plan.invoices')
    const errorText = useErrorText()
    const [invoices, setInvoices] = useState<InvoiceSummary[] | null>(null)

    useEffect(() => {
        let cancelled = false
        listInvoicesAction().then(result => {
            if (cancelled) return
            if (!result.ok) toast.error(t('loadFailed'), { description: errorText(result) })
            setInvoices(result.ok ? result.invoices : [])
        })
        return () => {
            cancelled = true
        }
    }, [reload, t, errorText])

    return invoices
}

const INVOICE_STATUSES = ['draft', 'open', 'uncollectible', 'void'] as const

export function invoiceStatusLabel(status: string, t: ReturnType<typeof useTranslations<'billing.plan.invoices'>>): string {
    const known = INVOICE_STATUSES.find(candidate => candidate === status)
    return known ? t(`status.${known}`) : status
}
