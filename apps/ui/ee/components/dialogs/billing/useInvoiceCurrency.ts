'use client'

import type { Currency } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import type { CurrencyLock, PendingCurrencyChange } from '@/ee/lib/billing/currency-change'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'

import type { InvoiceCurrency } from './tiles/PaymentPanels'

type Billed = { currency: Currency; pendingCurrency: PendingCurrencyChange | null; currencyLock: CurrencyLock | null }

// The currency of the invoices, changed on the spot: the choice shows while Stripe is asked, and goes
// back when it is refused.
export function useInvoiceCurrency(billed: Billed, change: (currency: Currency) => Promise<{ ok: true } | ({ ok: false } & Refusal)>, onChanged?: () => Promise<void>): InvoiceCurrency {
    const t = useTranslations('billing.tiles.payment')
    const errorText = useErrorText()
    const [asked, setAsked] = useState<Currency | null>(null)

    const onChange = async (currency: Currency) => {
        if (currency === billed.currency) return
        setAsked(currency)
        try {
            const result = await change(currency)
            if (!result.ok) toast.error(errorText(result))
            await onChanged?.()
        } finally {
            setAsked(null)
        }
    }

    return {
        value: asked ?? billed.currency,
        startsAt: billed.pendingCurrency?.at ?? null,
        locked: billed.currencyLock ? t('currencyLocked', { reason: billed.currencyLock }) : undefined,
        changing: asked !== null,
        onChange: currency => void onChange(currency),
    }
}
