'use client'

import type { BillingInterval, Currency } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { buyAppsPackAction, loadOrganizationAppsAction, requestAppsPackAction } from '@/ee/actions/organization-apps.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { useErrorText } from '@/hooks/useErrorText'
import { clearSearchParams } from '@/lib/clear-search-params'

import { AppsSkeleton, AppsView } from './apps/AppsView'
import type { AppsPack, AppsState } from './apps/types'
import { useConsole, useWriteBlock } from './ConsoleProvider'
import { useBlockReason } from './useBlockReason'
import { useConsoleData } from './useConsoleData'

// `paid`: back from Stripe's page, while the payment's answer is on its way the offer would be a lie.
export function AppsScreen({ initial, paid }: { initial: { apps: AppsState }; paid: boolean }) {
    const t = useTranslations('organization.apps.offer')
    const errorText = useErrorText()
    const { brand } = useConsole()
    const blockReason = useBlockReason(useWriteBlock('owner'))
    const { data } = useConsoleData(initial, loadOrganizationAppsAction, { waiting: ({ apps }) => paid && apps.kind === 'offer' })
    const [pending, setPending] = useState<AppsPack | null>(null)
    // Asked once: the team already heard of it.
    const [asked, setAsked] = useState(false)

    // The pack came in: a reload of the page no longer waits for a payment.
    useEffect(() => {
        if (paid && data.apps.kind !== 'offer') clearSearchParams('apps')
    }, [paid, data.apps.kind])

    if (paid && data.apps.kind === 'offer') return <AppsSkeleton />

    const buy = async (pack: AppsPack, interval: BillingInterval, currency: Currency) => {
        setPending(pack)
        if (data.apps.kind === 'offer' && data.apps.manual) {
            const result = await requestAppsPackAction(pack, interval)
            setPending(null)
            if (!result.ok) return void toast.error(errorText(result))
            setAsked(true)
            toast.success(t('asked'))
            return
        }
        const result = await buyAppsPackAction(pack, interval, currency)
        if (result.ok) return window.location.assign(result.url)
        setPending(null)
        toast.error(errorText(result))
    }

    return <AppsView state={data.apps} brand={brand} brandHref={CONSOLE_SECTIONS.brand ?? '#'} blockReason={blockReason ?? (asked ? t('asked') : undefined)} pending={pending} onBuy={buy} />
}
