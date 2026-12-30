'use client'

import { keepOrganizationSeatsAction, keepOrganizationSubscriptionAction, loadOrganizationBillingAction, openOrganizationPortalAction, quoteOrganizationSeatsAction, renewOrganizationAction, saveAutoTopUpAction } from '@/ee/actions/organization-billing.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'

import { BillingView } from './BillingView'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

export function BillingScreen({ initial }: { initial: { billing: OrganizationBilling } }) {
    const block = useWriteBlock('owner')
    const { reload: reloadConsole } = useConsole()
    const { data, reload } = useConsoleData(initial, loadOrganizationBillingAction)
    const { submit } = useConsoleChange(() => Promise.all([reload(), reloadConsole()]))

    const leaveFor = async (send: () => Promise<{ ok: true; url: string } | { ok: false; error: string }>) => {
        const result = await send()
        if (result.ok) window.location.assign(result.url)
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
            onRenew={seats => leaveFor(() => renewOrganizationAction(seats))}
        />
    )
}
