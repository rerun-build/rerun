'use client'

import { DEFAULT_CURRENCY, type Currency } from '@rerun/contracts'
import { usePreferredCurrency } from '@rerun/ui/forms'
import { useRouter } from 'next/navigation'

import { changeOrganizationCurrencyAction, keepOrganizationSeatsAction, keepOrganizationSubscriptionAction, loadOrganizationBillingAction, openOrganizationPortalAction, quoteOrganizationSeatsAction, renewOrganizationAction, saveAutoTopUpAction } from '@/ee/actions/organization-billing.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'

import { BillingView } from './BillingView'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

export function BillingScreen({ initial }: { initial: { billing: OrganizationBilling } }) {
    const router = useRouter()
    const block = useWriteBlock('owner')
    const { pickCurrency } = usePreferredCurrency()
    const { reload: reloadConsole } = useConsole()
    const { data, reload } = useConsoleData(initial, loadOrganizationBillingAction)
    const { submit } = useConsoleChange(() => Promise.all([reload(), reloadConsole()]))

    const leaveFor = async (send: () => Promise<{ ok: true; url: string } | { ok: false; error: string }>) => {
        const result = await send()
        if (result.ok) window.location.assign(result.url)
        return result
    }

    // Over, nothing is billed: the choice is the person's own, for the subscription that starts again.
    const changeCurrency = async (currency: Currency) => {
        if (data.billing.mode === 'stripe' && data.billing.status === 'ended') {
            pickCurrency(currency)
            await reload()
            return { ok: true as const }
        }
        const result = await submit(() => changeOrganizationCurrencyAction(currency))
        // The other prices of the console read it from the layout.
        router.refresh()
        return result
    }

    return (
        <BillingView
            billing={data.billing}
            block={block}
            onQuote={quoteOrganizationSeatsAction}
            onChangeSeats={seats => submit(() => runOrganizationSeatsChange(seats))}
            onPortal={() => leaveFor(openOrganizationPortalAction)}
            onKeep={() => submit(keepOrganizationSubscriptionAction)}
            onKeepSeats={() => submit(keepOrganizationSeatsAction)}
            onAutoTopUp={change => submit(() => saveAutoTopUpAction(change))}
            onRenew={seats => leaveFor(() => renewOrganizationAction(seats, data.billing.mode === 'stripe' ? data.billing.currency : DEFAULT_CURRENCY))}
            onCurrency={changeCurrency}
        />
    )
}
