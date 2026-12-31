'use client'

import { usePriceText } from '@/hooks/usePriceText'
import { BASE_PLAN_CREDITS, TRIAL_CREDITS, creditsFromMicros, formatCredits } from '@rerun/contracts'
import { useLocale, useTranslations } from 'next-intl'

import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { cardBrandName } from '@/ee/lib/billing/card-brand'
import type { SubscriptionState } from '@/ee/services/billing'
import { useSession } from '@/supabase/session/SessionProvider'

import { ShowcasePacks } from '../credit-packs/ShowcasePacks'
import { useCreditPackPurchase } from '../credit-packs/useCreditPackPurchase'
import { RerunCreditSwitch } from '../credit-usage/RerunCreditSwitch'
import { UsageChart } from '../credit-usage/UsageChart'
import type { CreditUsageState } from '../credit-usage/useCreditUsage'
import { CountFlow, PayFooter, SummaryRows } from '../parts'
import { LOW_CREDITS } from './account'
import { billingDate, CardLine, Explain, Note, Panel } from './bits'
import type { PanelProps, TilesData } from './views'

export function creditsLeftOf(credit: CreditUsageState): { left: number; whole: number } {
    return { left: creditsFromMicros(credit.balance?.leftMicros ?? 0), whole: creditsFromMicros(credit.balance?.wholeMicros ?? 0) }
}

export function creditsPercent({ left, whole }: { left: number; whole: number }): number {
    return whole > 0 ? (left / whole) * 100 : 0
}

function lockedReasonOf(state: Pick<SubscriptionState, 'status' | 'cancelAtPeriodEnd'>, t: ReturnType<typeof useTranslations<'billing.tiles.credits'>>): string | undefined {
    if (state.status === 'past_due') return t('locked.pastDue')
    if (state.cancelAtPeriodEnd) return t('locked.canceling')
    return undefined
}

// The balance, the packs that top it up, the switch that stops all spending, and the way to usage.
// A workspace with no monthly credit (a lifetime deal) only holds what it bought.
export function CreditsPanel({
    state,
    data,
    go,
    onDone,
}: {
    state: Pick<SubscriptionState, 'status' | 'cancelAtPeriodEnd' | 'card'>
    data: Pick<TilesData, 'credit'>
    go: (view: 'plan' | 'usage') => void
    onDone: PanelProps['onDone']
}) {
    const t = useTranslations('billing.tiles.credits')
    const figures = creditsLeftOf(data.credit)

    if (state.status === 'trialing') {
        return (
            <Panel>
                <p className="text-4xl font-semibold tracking-tight tabular-nums">
                    <CountFlow value={figures.left} />
                </p>
                <Progress value={creditsPercent(figures)} size="md" label={t('leftLabel')} />
                <Explain>{t('trialLeft', { trial: TRIAL_CREDITS, monthly: BASE_PLAN_CREDITS })}</Explain>
                <Note>{t('packsAfterTrial')}</Note>
                <PayFooter cta={t('startPro')} onClick={() => go('plan')} />
            </Panel>
        )
    }

    return <PaidCreditsPanel state={state} data={data} go={go} onDone={onDone} />
}

// Mounted only once packs are on sale, so a trial quotes nothing with Stripe.
function PaidCreditsPanel({ state, data, go, onDone }: Parameters<typeof CreditsPanel>[0]) {
    const money = usePriceText()
    const t = useTranslations('billing.tiles.credits')
    const locale = useLocale()
    const { workspace } = useSession()
    const credit = data.credit
    const balance = credit.balance
    const figures = creditsLeftOf(credit)
    const monthlyMicros = workspace?.rerun_budget_micros ?? 0
    const purchase = useCreditPackPurchase({
        lockedReason: lockedReasonOf(state, t),
        onPaid: ({ added, chargedCents, card }) => {
            const charged = card ?? state.card
            onDone({
                title: t('success.title', { count: added }),
                body: t('success.body', { count: figures.left + added }),
                rows: charged ? [{ label: t('success.chargedTo', { card: `${cardBrandName(charged.brand)} •••• ${charged.last4}` }), value: money(chargedCents) }] : undefined,
            })
        },
    })

    return (
        <Panel>
            <div className="flex flex-col gap-2">
                <div className="text-4xl font-semibold tracking-tight tabular-nums">{balance ? <CountFlow value={figures.left} /> : <Skeleton className="h-10 w-28" />}</div>
                <Progress value={creditsPercent(figures)} size="md" tone={figures.left < LOW_CREDITS ? 'destructive' : 'brand'} label={t('leftLabel')} />
                <Explain>{t('ownAi')}</Explain>
            </div>
            <SummaryRows
                rows={[
                    ...(monthlyMicros > 0
                        ? [
                              {
                                  label: credit.resetsOn ? t('thisMonthResets', { date: billingDate(credit.resetsOn, locale) }) : t('thisMonth'),
                                  value: t('monthOf', { left: formatCredits(balance?.monthLeftMicros ?? 0, locale), total: formatCredits(monthlyMicros, locale) }),
                              },
                          ]
                        : []),
                    { label: t('fromPacks'), value: formatCredits(balance?.topupLeftMicros ?? 0, locale) },
                ]}
            />
            <ShowcasePacks
                onPay={purchase.pay}
                prices={purchase.prices}
                paying={purchase.paying}
                disabled={!purchase.settled}
                disabledReason={purchase.disabledReason}
                error={purchase.error}
                consent={purchase.consent}
            />
            {purchase.settled && !purchase.onCheckout && <CardLine card={purchase.card ?? state.card} />}
            <RerunCreditSwitch paused={credit.paused} />
            <button type="button" onClick={() => go('usage')} className="w-fit text-sm text-brand underline-offset-4 hover:underline">
                {t('seeUsage')}
            </button>
        </Panel>
    )
}

const TOP_COWORKERS = 5

// What the period spent so far: each day, the split between the models and paid data, and who spent it.
// Every figure covers the same days, so the split adds up to the total above it.
export function UsagePanel({ data }: { data: Pick<TilesData, 'credit'> }) {
    const t = useTranslations('billing.tiles.usage')
    const tUsage = useTranslations('billing.usage')
    const locale = useLocale()
    const { usage, balance, trial } = data.credit

    if (!usage || !balance) {
        return (
            <Panel>
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-28 w-full rounded-lg" />
                <Skeleton className="h-24 w-full rounded-xl" />
            </Panel>
        )
    }

    const totalOf = (day: { aiMicros: number; dataMicros: number }) => day.aiMicros + day.dataMicros
    const spentMicros = usage.days.reduce((sum, day) => sum + totalOf(day), 0)
    const aiMicros = usage.days.reduce((sum, day) => sum + day.aiMicros, 0)
    const dataMicros = usage.days.reduce((sum, day) => sum + day.dataMicros, 0)
    const coworkers = [...usage.byCoworker].sort((a, b) => totalOf(b) - totalOf(a)).slice(0, TOP_COWORKERS)
    const coworkersTotal = Math.max(usage.byCoworker.reduce((sum, row) => sum + totalOf(row), 0), 1)

    return (
        <Panel>
            <div className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">{t('lastDays', { count: usage.days.length, credits: formatCredits(spentMicros, locale) })}</p>
                <UsageChart usage={usage} balance={balance} trial={trial} mode="daily" />
            </div>
            <SummaryRows
                rows={[
                    { label: tUsage('kind.ai'), value: formatCredits(aiMicros, locale) },
                    { label: tUsage('kind.data'), value: formatCredits(dataMicros, locale) },
                ]}
            />
            <p className="text-sm font-medium">{t('byCoworker')}</p>
            {coworkers.length ? (
                <div className="flex flex-col gap-3">
                    {coworkers.map(row => {
                        const name = row.coworker?.name ?? tUsage('otherCoworker')
                        return (
                            <div key={row.coworker?.id ?? 'other'} className="flex flex-col gap-1.5">
                                <div className="flex justify-between gap-3 text-sm">
                                    <span className="truncate">{name}</span>
                                    <span className="text-muted-foreground tabular-nums">{formatCredits(totalOf(row), locale)}</span>
                                </div>
                                <Progress value={(totalOf(row) / coworkersTotal) * 100} size="sm" label={name} />
                            </div>
                        )
                    })}
                </div>
            ) : (
                <Explain>{t('empty')}</Explain>
            )}
        </Panel>
    )
}
