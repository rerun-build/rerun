'use client'

import { track } from '@rerun/analytics/client'
import { PACK_PLATFORMS, WHITE_LABEL_APPS_COMMITMENT_MONTHS, WHITE_LABEL_APPS_PACKS, whiteLabelAppsPriceCents, whiteLabelAppsSetupCents, type BillingInterval, type Brand, type Currency } from '@rerun/contracts'
import { ChoiceCards, CurrencyPicker, InfoHint, useCurrency } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { Badge, GlassStatus } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { IntervalToggle, UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { MailIcon } from '@/lib/icons'
import { HELP_EMAIL } from '@/lib/site'

import type { WriteGuard } from '../frame/WriteGuard'
import { useMoney } from '../useMoney'
import { AppsBanner } from './AppsBanner'
import { PlatformLogos } from './AppsParts'
import type { AppsPack } from './types'

export type AppsOfferProps = {
    brand: Brand
    // Billed by hand: the agency asks, Rerun's team turns the pack on.
    manual: boolean
    // Asked once: the team already heard of it.
    asked: boolean
    held: WriteGuard
    pending: AppsPack | null
    onBuy: (pack: AppsPack, interval: BillingInterval, currency: Currency) => void
}

// The agency's app on its clients' devices, the packs, and what the chosen one costs beside them.
export function AppsOffer({ brand, ...checkout }: AppsOfferProps) {
    const { currency, setCurrency } = useCurrency()
    const t = useTranslations('organization.apps.offer')
    const money = useMoney()
    const [chosen, setChosen] = useState<AppsPack>('pack')
    const [interval, setBillingInterval] = useState<BillingInterval>('yearly')
    const priceOf = (pack: AppsPack) => whiteLabelAppsPriceCents(pack, interval, currency)
    const saved = money(priceOf('mobile') + priceOf('desktop') - priceOf('pack'))
    const changeInterval = (next: BillingInterval) => {
        track('org_apps_interval_changed', { interval: next })
        setBillingInterval(next)
    }
    return (
        <article className="@container overflow-hidden rounded-3xl bg-background shadow-(--shadow-popover) ring-1 ring-border">
            <AppsBanner pack={chosen} brand={brand} />
            <div className="grid gap-6 p-5 @xl:p-7 @3xl:grid-cols-[minmax(0,1fr)_20rem] @3xl:items-stretch @3xl:gap-8">
                <div className="flex min-w-0 flex-col gap-5">
                    <div className="space-y-1">
                        <h2 className="flex items-center gap-1.5 text-xl font-semibold tracking-tight">
                            {t('title')}
                            <InfoHint about={t('title')}>{t('info')}</InfoHint>
                        </h2>
                        <p className="text-sm text-pretty text-muted-foreground">{t('lead', { name: brand.name })}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <IntervalToggle value={interval} onChange={changeInterval} yearlyBadge={t('setupOffered')} />
                        {setCurrency && <CurrencyPicker value={currency} onChange={setCurrency} disabled={checkout.pending !== null} />}
                    </div>
                    <ChoiceCards
                        label={t('choose')}
                        value={chosen}
                        onChange={setChosen}
                        options={WHITE_LABEL_APPS_PACKS.map(pack => ({
                            value: pack,
                            label: t(`packs.${pack}`),
                            summary: t(interval === 'monthly' ? 'pricePerMonth' : 'pricePerYear', { amount: money(priceOf(pack)) }),
                            visual: (
                                <span className="mb-2 flex min-h-5 flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                                    <PlatformLogos platforms={PACK_PLATFORMS[pack]} />
                                    {pack === 'pack' && (
                                        <Badge size="xs" tone="green" glow={false}>
                                            {t(interval === 'monthly' ? 'savePerMonth' : 'save', { amount: saved })}
                                        </Badge>
                                    )}
                                </span>
                            ),
                        }))}
                    />
                </div>
                <Checkout pack={chosen} interval={interval} organization={brand.name} {...checkout} />
            </div>
        </article>
    )
}

type CheckoutProps = Omit<AppsOfferProps, 'brand'> & { pack: AppsPack; interval: BillingInterval; organization: string }

function Checkout({ pack, interval, organization, manual, asked, held, pending, onBuy }: CheckoutProps) {
    const { currency } = useCurrency()
    const t = useTranslations('organization.apps.offer')
    const money = useMoney()
    const setup = money(whiteLabelAppsSetupCents(pack, currency))
    const buy = () => {
        track('org_apps_buy_clicked', { pack, interval, by_hand: manual })
        onBuy(pack, interval, currency)
    }
    return (
        <div className="flex flex-col gap-4 rounded-2xl bg-background p-5 ring-1 ring-border @3xl:h-full">
            <div className="space-y-1">
                <p className="text-sm font-medium text-muted-foreground">
                    <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span key={pack} {...MOTION.fade} className="inline-block">
                            {t(`packs.${pack}`)}
                        </motion.span>
                    </AnimatePresence>
                </p>
                <p className="text-4xl font-bold tracking-tight tabular-nums">
                    <UsdFlow cents={whiteLabelAppsPriceCents(pack, interval, currency)} />
                    <span className="ms-1.5 text-sm font-medium tracking-normal text-muted-foreground">{t(interval === 'monthly' ? 'perMonth' : 'perYear')}</span>
                </p>
            </div>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
                <li className="flex items-start gap-1.5">
                    <GlassStatus size="xs" className="mt-px" />
                    <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span key={`${interval}-${pack}`} {...MOTION.fade}>
                            {interval === 'monthly' ? t('setupOnce', { amount: setup }) : t.rich('setup', { amount: setup, strike: chunks => <s>{chunks}</s> })}
                        </motion.span>
                    </AnimatePresence>
                </li>
                <AnimatePresence initial={false}>
                    {interval === 'monthly' && (
                        <motion.li key="commitment" {...MOTION.collapse} className="flex items-start gap-1.5 overflow-hidden">
                            <GlassStatus size="xs" className="mt-px" />
                            {t('commitment', { months: WHITE_LABEL_APPS_COMMITMENT_MONTHS })}
                        </motion.li>
                    )}
                </AnimatePresence>
                <li>{t('taxes')}</li>
            </ul>
            <div className="mt-auto flex flex-wrap gap-2">
                <Button variant="outline" size="lg" asChild className="flex-1 px-4">
                    <a href={`mailto:${HELP_EMAIL}?subject=${encodeURIComponent(t('contactSubject', { organization }))}`} onClick={() => track('apps_offer_contact_clicked', { pack, billing: interval })}>
                        <MailIcon />
                        {t('contact')}
                    </a>
                </Button>
                <Button size="lg" loading={pending === pack} disabled={asked || (pending !== null && pending !== pack)} onClick={held.guard(buy)} className="flex-1 px-6">
                    {t(asked ? 'asked' : manual ? 'ask' : 'buy')}
                </Button>
            </div>
        </div>
    )
}
