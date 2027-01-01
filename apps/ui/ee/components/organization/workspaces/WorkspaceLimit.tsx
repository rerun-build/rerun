'use client'

import { tieredMonthlyCents } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { quoteOrganizationSeatsAction } from '@/ee/actions/organization-billing.actions'
import { runOrganizationSeatsChange } from '@/ee/lib/billing/plan-payment'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'

import { useCanAddPlace, useConsole } from '../ConsoleProvider'
import { LimitNote } from '../page/LimitNote'
import { SeatsDialog } from '../SeatsDialog'
import { useConsoleChange } from '../useConsoleChange'
import { useMoney } from '../useMoney'
import { useSeatPrice } from './useSeatPrice'

// Every workspace of the plan is in use: what opens another, for whoever may take it.
export function WorkspaceLimit({ shown }: { shown: boolean }) {
    const t = useTranslations('organization.workspaces')
    const locale = useLocale()
    const { role, billingNotice, maxWorkspaces } = useConsole()
    const canAddPlace = useCanAddPlace()
    const owner = role === 'owner'
    const trialEnd = billingNotice?.status === 'trialing' ? billingNotice.date : null
    const { seats } = useSeatPrice(shown && owner && trialEnd !== null)

    if (trialEnd !== null) {
        const date = longDate(trialEnd, locale)
        return (
            <LimitNote
                shown={shown}
                title={t('limit.trial')}
                line={seats ? t('limit.trialLine', { count: seats, date }) : t('limit.trialLineShort', { date })}
                action={
                    owner && (
                        <Button asChild size="sm" className="shrink-0 self-start sm:self-auto">
                            <Link href={CONSOLE_SECTIONS.billing!}>{seats ? t('limit.payNow', { count: seats }) : t('limit.payNowShort')}</Link>
                        </Button>
                    )
                }
            />
        )
    }
    if (canAddPlace) return <AddPlace shown={shown} />
    return owner ? <LimitNote shown={shown} title={t('limitReached', { max: maxWorkspaces })} line={t('limit.archive')} /> : <LimitNote shown={shown} title={t('limit.member')} />
}

function AddPlace({ shown }: { shown: boolean }) {
    const t = useTranslations('organization.create.addPlace')
    const tSeats = useTranslations('organization.seats')
    const money = useMoney()
    const { maxWorkspaces: seats, placesTaken, reload } = useConsole()
    const { submit } = useConsoleChange(reload)
    const { tiers, settled } = useSeatPrice(shown)
    const [adding, setAdding] = useState(false)
    const more = tiers ? tieredMonthlyCents(tiers, seats + 1) - tieredMonthlyCents(tiers, seats) : null
    return (
        <>
            <LimitNote
                shown={shown}
                title={t('title', { count: seats })}
                line={t('description')}
                action={
                    <Button size="sm" loading={!settled} onClick={() => setAdding(true)} className="shrink-0 self-start sm:self-auto">
                        {more === null ? tSeats('title') : t('add', { amount: money(more) })}
                    </Button>
                }
            />
            <SeatsDialog open={adding} onOpenChange={setAdding} seats={seats} floor={placesTaken} initial={seats + 1} tiers={tiers} onQuote={quoteOrganizationSeatsAction} onChange={next => submit(() => runOrganizationSeatsChange(next))} />
        </>
    )
}
