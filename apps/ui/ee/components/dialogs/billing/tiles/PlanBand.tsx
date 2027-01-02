'use client'

import { usePriceText } from '@/hooks/usePriceText'
import { MACHINE_SPECS } from '@rerun/contracts'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { AppIcon } from '@/components/apps/PaidAppViews'
import { BrandLogo } from '@/components/brand/BrandLogo'
import { Button } from '@/components/ui/button'
import { DeepBand } from '@/components/ui/shader-band'
import { savedCardName } from '@/ee/lib/billing/card-brand'
import { INCLUDED_MACHINE_SIZE, ZERO_QUANTITIES, addonPriceCents, machinePriceCents } from '@/ee/lib/billing/plans'
import type { SubscriptionState } from '@/ee/services/billing'
import { appInfo } from '@/lib/apps/catalog'
import { APP_ADDON_KEYS } from '@/lib/apps/types'
import { SLOT_APP_SLUGS } from '@rerun/contracts'
import { DatabaseIcon, Receipt, ServerIcon, TagIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useSession } from '@/supabase/session/SessionProvider'

import { BilledFlow } from '../parts'
import { planBadge, planBillCents } from './account'
import { billingDate } from './bits'
import type { PanelProps } from './views'

// The pause of the cancel flow, set or under way: its dates, as the workspace row keeps them.
export function usePlanPause(): { startsAt: string; endsAt: string } | null {
    const { workspace } = useSession()
    return workspace?.pause_starts_at && workspace.pause_ends_at ? { startsAt: workspace.pause_starts_at, endsAt: workspace.pause_ends_at } : null
}

type BillLine = { key: string; icon: ReactNode; label: string; detail?: string; cents: number }

// What the plan bills each period, line by line. The lines add up to `planBillCents`: a promo the
// workspace keeps reads as its own line rather than hidden in a price. `dueCents`, what Stripe will
// actually charge, adds the difference (tax, a month earned by a referral) as one more line.
function useBillLines(state: Pick<SubscriptionState, 'currency' | 'interval' | 'quantities' | 'machineSize' | 'monthlyDiscountCents' | 'addonDiscountCents'>, dueCents: number | null): { lines: BillLine[]; totalCents: number } {
    const t = useTranslations('billing.tiles.home.plan.lines')
    const tInvoice = useTranslations('billing.tiles.invoice')
    const tSpecs = useTranslations('billing.machine.specs')
    const tSize = useTranslations('billing.machine.sizes')
    const { interval, quantities, machineSize } = state
    const { currency } = state
    const specs = MACHINE_SPECS[machineSize]
    const packs = quantities.storage_pack
    const listed: BillLine[] = [
        { key: 'plan', icon: <BrandLogo size="sm" className="size-6" />, label: tInvoice('plan'), detail: t('planDetail'), cents: planBillCents({ ...state, machineSize: INCLUDED_MACHINE_SIZE }, ZERO_QUANTITIES, interval) },
        {
            key: 'machine',
            icon: <ServerIcon className="size-4 text-muted-foreground" />,
            label: tInvoice('machine', { size: tSize(machineSize) }),
            detail: [tSpecs('vcpus', { count: specs.vcpus }), tSpecs('memory', { gb: specs.memoryGib }), tSpecs('disk', { gb: specs.diskGib })].join(' · '),
            cents: machineSize === INCLUDED_MACHINE_SIZE ? 0 : machinePriceCents(machineSize, interval, currency),
        },
        { key: 'storage', icon: <DatabaseIcon className="size-4 text-muted-foreground" />, label: tInvoice('storage', { count: packs }), cents: packs * addonPriceCents('storage_pack', interval, currency) },
        ...SLOT_APP_SLUGS.map(slug => {
            const count = quantities[APP_ADDON_KEYS[slug]]
            return { key: slug, icon: <AppIcon slug={slug} size="xs" />, label: appInfo(slug).name, detail: t('slots', { count }), cents: count * addonPriceCents(APP_ADDON_KEYS[slug], interval, currency) }
        }),
    ].filter(line => line.cents > 0)
    const totalCents = planBillCents(state, quantities, interval)
    const discount = listed.reduce((sum, line) => sum + line.cents, 0) - totalCents
    const discounted = discount > 0 ? [...listed, { key: 'discount', icon: <TagIcon className="size-4 text-muted-foreground" />, label: t('discount'), cents: -discount }] : listed
    if (dueCents === null || dueCents === totalCents) return { lines: discounted, totalCents }
    return { lines: [...discounted, { key: 'adjustment', icon: <Receipt className="size-4 text-muted-foreground" />, label: t('adjustment'), cents: dueCents - totalCents }], totalCents: dueCents }
}

function BillLines({ lines }: { lines: BillLine[] }) {
    const money = usePriceText()
    return (
        <ul className="flex flex-col py-1">
            {lines.map((line, index) => (
                <li key={line.key}>
                    <Appear preset="fade" delay={staggerDelay(index)} className="flex items-center gap-3 py-2 text-sm">
                        <span className="flex size-6 shrink-0 items-center justify-center">{line.icon}</span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate">{line.label}</span>
                            {line.detail && <span className="block text-xs text-pretty text-muted-foreground">{line.detail}</span>}
                        </span>
                        <span className="tabular-nums">{money(line.cents)}</span>
                    </Appear>
                </li>
            ))}
        </ul>
    )
}

// The plan on the band, and its next invoice as a white sheet laid on it.
export function PlanBand({ state, data, go }: Pick<PanelProps, 'state' | 'data' | 'go'>) {
    const money = usePriceText()
    const t = useTranslations('billing.tiles.home.plan')
    const locale = useLocale()
    const trial = state.status === 'trialing'
    const badge = planBadge(state)
    const pause = usePlanPause()
    // The renewals an offer covers cost nothing: the date that matters is the first one billed in full.
    const offer = !trial && !pause && !state.cancelAtPeriodEnd ? state.partnerOffer : null
    // Stripe's preview of the next invoice, tax and credits included. An offer or a pause voids the
    // invoices before the one the sheet is about, so there the plan's own price stands.
    const due = !offer && !pause && !state.cancelAtPeriodEnd ? state.nextInvoice : null
    // A switch of interval set for the renewal bills the new selection.
    const billed = state.pendingSwitch ? { ...state, ...state.pendingSwitch.selection } : state
    const { lines, totalCents } = useBillLines(billed, due?.amountCents ?? null)
    // The plan's price as it stands today, which the band itself states.
    const planCents = planBillCents(state, state.quantities, state.interval)
    // Every invoice is voided until the pause ends: that is the next date the plan is billed on.
    const renewsAt = due?.at ?? (trial ? (data.trialEndsAt ?? state.periodEnd) : offer ? offer.endsAt : pause && !state.cancelAtPeriodEnd ? pause.endsAt : state.periodEnd)
    const date = renewsAt ? billingDate(renewsAt, locale) : ''
    const badgeLabel =
        badge.kind === 'ends'
            ? t('badge.ends', { date })
            : badge.kind === 'monthlyFrom'
              ? t('badge.monthlyFrom', { date: state.pendingSwitch ? billingDate(state.pendingSwitch.at, locale) : date })
              : t(`badge.${badge.kind}`)
    const chargedOn = () => {
        if (state.cancelAtPeriodEnd) return t('sheet.ends', { date })
        if (!state.card) return t('sheet.on', { date })
        const card = savedCardName(state.card)
        return state.card.kind === 'link' ? t('sheet.with', { date, method: card }) : t('sheet.onCard', { date, card })
    }

    return (
        <DeepBand>
            <div className="relative flex flex-wrap items-center gap-x-5 gap-y-4 p-5 @lg:p-6">
                <BrandLogo size="lg" />
                <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="text-2xl leading-tight font-bold tracking-tight">{t('name')}</p>
                        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-medium', badge.tone === 'red' ? 'light bg-white text-destructive' : badge.tone === 'orange' ? 'light bg-white text-warning' : 'bg-white/15 ring-1 ring-white/25')}>{badgeLabel}</span>
                    </div>
                    <p className="mt-1 text-sm font-semibold">{trial ? t('trialLine', { date, amount: money(totalCents) }) : offer ? t('offerLine', { offer: offer.name, date, amount: money(planCents) }) : <BilledFlow cents={planCents} interval={state.interval} />}</p>
                </div>
                <Button variant="band" onClick={() => go('plan')}>
                    {trial ? t('startPro') : t('manage')}
                </Button>
            </div>
            <div className="relative mx-2 mb-2 rounded-xl bg-background px-4 pt-3 text-foreground shadow-sm @lg:mx-3 @lg:mb-3">
                <p className="text-sm font-medium">{state.cancelAtPeriodEnd ? t('sheet.lastTitle') : trial ? t('sheet.firstTitle') : t('sheet.title')}</p>
                <p className={cn('text-xs text-pretty text-muted-foreground', state.cancelAtPeriodEnd && 'pb-3')}>{chargedOn()}</p>
                {!state.cancelAtPeriodEnd && (
                    <>
                        <div className="mt-2 border-t border-border/70">
                            <BillLines lines={lines} />
                        </div>
                        <div className="flex items-baseline justify-between gap-3 border-t border-border/70 py-3">
                            <span className="text-sm font-medium">{billed.interval === 'yearly' ? t('sheet.totalYear') : t('sheet.totalMonth')}</span>
                            <span className="text-lg font-semibold tabular-nums">{money(totalCents)}</span>
                        </div>
                    </>
                )}
            </div>
        </DeepBand>
    )
}
