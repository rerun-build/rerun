'use client'

import { isLifetimePlan, isSubscriptionEntitled } from '@rerun/cloud/billing'
import { currencyOf, type Currency } from '@rerun/contracts'
import { CurrencyProvider, PreferredCurrency } from '@rerun/ui/forms'
import type { ReactNode } from 'react'

import { useSession } from '@/supabase/session/SessionProvider'

/** Prices in the currency someone is already billed in, else in the person's own, which they may change. */
export function BilledCurrency({ billed, children }: { billed: Currency | null; children: ReactNode }) {
    if (billed) return <CurrencyProvider currency={billed}>{children}</CurrencyProvider>
    return <PreferredCurrency>{children}</PreferredCurrency>
}

/**
 * The currency of every price of the app: the one a subscribed workspace is billed in, else the person's
 * own. A lifetime plan is no subscription: its add-ons may have one, which their panels read at Stripe.
 */
export function WorkspaceCurrency({ children }: { children: ReactNode }) {
    const { workspace } = useSession()
    const billed = !!workspace && isSubscriptionEntitled(workspace.subscription_status) && !isLifetimePlan(workspace)
    return <BilledCurrency billed={billed ? currencyOf(workspace.billing_currency) : null}>{children}</BilledCurrency>
}
