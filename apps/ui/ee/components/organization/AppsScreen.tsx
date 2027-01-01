'use client'

import type { BillingInterval, Currency } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { buyAppsPackAction, loadOrganizationAppsAction, requestAppsPackAction } from '@/ee/actions/organization-apps.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { clearSearchParams } from '@/lib/clear-search-params'

import { AppsSkeleton, AppsView } from './apps/AppsView'
import type { AppsPack, AppsState } from './apps/types'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { useConsoleChange } from './useConsoleChange'
import { useConsoleData } from './useConsoleData'

// `paid`: back from Stripe's page, while the payment's answer is on its way the offer would be a lie.
export function AppsScreen({ initial, paid }: { initial: { apps: AppsState }; paid: boolean }) {
    const t = useTranslations('organization.apps.offer')
    const { brand } = useConsole()
    const block = useWriteBlock('owner')
    const { data, reload } = useConsoleData(initial, loadOrganizationAppsAction, { waiting: ({ apps }) => paid && apps.kind === 'offer' })
    const { pending, run, leaveFor } = useConsoleChange<AppsPack>(reload)
    const [asked, setAsked] = useState(false)

    // The pack came in: a reload of the page no longer waits for a payment.
    useEffect(() => {
        if (paid && data.apps.kind !== 'offer') clearSearchParams('apps')
    }, [paid, data.apps.kind])

    if (paid && data.apps.kind === 'offer') return <AppsSkeleton />

    const manual = data.apps.kind === 'offer' && data.apps.manual
    const ask = (pack: AppsPack, interval: BillingInterval) =>
        run(pack, () => requestAppsPackAction(pack, interval), {
            done: () => {
                setAsked(true)
                toast.success(t('asked'))
            },
        })
    const buy = (pack: AppsPack, interval: BillingInterval, currency: Currency) => leaveFor(pack, () => buyAppsPackAction(pack, interval, currency))

    return <AppsView state={data.apps} brand={brand} brandHref={CONSOLE_SECTIONS.brand ?? '#'} block={block} asked={asked} pending={pending} onBuy={manual ? ask : buy} />
}
