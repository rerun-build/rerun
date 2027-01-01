'use client'

import { track } from '@rerun/analytics/client'
import { tieredMonthlyCents } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { GlowButton } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { quoteOrganizationSeatsAction } from '@/ee/actions/organization-billing.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { cn } from '@/lib/utils'

import { useConsole } from '../ConsoleProvider'
import { Buddies } from '../getting-started/Buddies'
import { ConsolePage, WHITE_CARD, type PageBack } from '../page/ConsolePage'
import { SeatsDialog } from '../SeatsDialog'
import { useConsoleChange } from '../useConsoleChange'
import { useMoney } from '../useMoney'
import { useSeatPrice } from '../workspaces/useSeatPrice'
import { WorkspaceLimit } from '../workspaces/WorkspaceLimit'

// No place left for another client: the trial's one is taken, or the plan's.
export function ClientLimit({ back }: { back: PageBack }) {
    const t = useTranslations('organization.newClient')
    const { billingNotice } = useConsole()
    const trialEnd = billingNotice?.status === 'trialing' ? billingNotice.date : null
    return (
        <ConsolePage title={t('title')} back={back}>
            {trialEnd ? <TrialLimit trialEnd={trialEnd} /> : <WorkspaceLimit shown />}
        </ConsolePage>
    )
}

function TrialLimit({ trialEnd }: { trialEnd: string }) {
    const t = useTranslations('organization.newClient.limit')
    const locale = useLocale()
    const money = useMoney()
    const router = useRouter()
    const { role, reload } = useConsole()
    const owner = role === 'owner'
    const { submit } = useConsoleChange(reload)
    const { seats, tiers, settled } = useSeatPrice(owner)
    const [paying, setPaying] = useState(false)
    const date = longDate(trialEnd, locale)
    const amount = seats && tiers ? money(tieredMonthlyCents(tiers, seats)) : null

    useEffect(() => track('white_label_trial_limit_shown', {}), [])

    const change = async (next: number) => {
        const result = await submit(() => runOrganizationSeatsChange(next))
        if (result.ok) router.refresh()
        return result
    }

    return (
        <section className={cn(WHITE_CARD, 'flex flex-col items-center gap-6 px-5 py-12 text-center sm:py-16')}>
            <Buddies />
            <div className="flex max-w-md flex-col items-center gap-2">
                <h2 className="text-2xl font-semibold tracking-[-0.03em] text-balance">{t('title')}</h2>
                {owner && !settled ? <Skeleton className="h-4 w-72 max-w-full" /> : <p className="text-sm text-pretty text-muted-foreground">{!owner ? t('member') : seats && amount ? t('line', { count: seats, amount }) : t('lineShort')}</p>}
            </div>
            {owner && (
                <GlowButton
                    busy={!settled}
                    onClick={() => {
                        track('white_label_pay_now_clicked', { from: 'new_client' })
                        if (seats === null) router.push(CONSOLE_SECTIONS.billing!)
                        else setPaying(true)
                    }}
                >
                    {seats ? t('pay', { count: seats }) : t('payShort')}
                </GlowButton>
            )}
            <p className="text-xs text-muted-foreground">{seats ? t('wait', { count: seats, date }) : t('waitShort', { date })}</p>
            {seats !== null && <SeatsDialog open={paying} onOpenChange={setPaying} seats={seats} floor={1} initial={seats} tiers={tiers} endsTrial onQuote={quoteOrganizationSeatsAction} onChange={change} />}
        </section>
    )
}
