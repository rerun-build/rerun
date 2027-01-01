'use client'

import { DEFAULT_CURRENCY, type Currency } from '@rerun/contracts'
import { usePreferredCurrency } from '@rerun/ui/forms'
import { useRouter } from 'next/navigation'

import { changeOrganizationCurrencyAction, keepOrganizationSeatsAction, keepOrganizationSubscriptionAction, loadOrganizationBillingAction, openOrganizationPortalAction, quoteOrganizationSeatsAction, renewOrganizationAction, saveAutoTopUpAction } from '@/ee/actions/organization-billing.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { BillingView } from './billing/BillingView'
import type { BillingPending } from './billing/types'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

export function BillingScreen({ initial }: { initial: { billing: OrganizationBilling } }) {
    const router = useRouter()
    const block = useWriteBlock('owner')
    const { pickCurrency } = usePreferredCurrency()
    const { brand, workspaces, viewer, reload: reloadConsole } = useConsole()
    const { data, reload } = useConsoleData(initial, loadOrganizationBillingAction)
    const { pending, run, leaveFor, submit } = useConsoleChange<BillingPending>(() => Promise.all([reload(), reloadConsole()]))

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
            brand={brand}
            clients={workspaces}
            viewerEmail={viewer.email}
            block={block}
            actions={{
                pending,
                onPortal: () => leaveFor('portal', openOrganizationPortalAction),
                onKeep: () => run('keep', keepOrganizationSubscriptionAction),
                onRenew: seats => leaveFor('renew', () => renewOrganizationAction(seats, data.billing.mode === 'stripe' ? data.billing.currency : DEFAULT_CURRENCY)),
                onKeepSeats: () => run('keepSeats', keepOrganizationSeatsAction),
            }}
            onQuote={quoteOrganizationSeatsAction}
            onChangeSeats={seats => submit(() => runOrganizationSeatsChange(seats))}
            onAutoTopUp={change => submit(() => saveAutoTopUpAction(change))}
            loadPayments={cursor => readFromHub('organizationPayments', cursor)}
            onCurrency={changeCurrency}
        />
    )
}
