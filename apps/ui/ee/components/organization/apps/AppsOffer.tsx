'use client'

import { CurrencyPicker, useCurrency } from '@rerun/ui/forms'
import { PACK_PLATFORMS, WHITE_LABEL_APPS_COMMITMENT_MONTHS, WHITE_LABEL_APPS_PACKS, whiteLabelAppsPriceCents, whiteLabelAppsSetupCents, type BillingInterval, type Brand, type Currency } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { MOTION } from '@rerun/ui/motion'
import { Badge, GlassStatus, RadioDot, useClientValue, useResolvedIsMobile } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { AppStoreLogo, GooglePlayLogo, PlatformLogo, WindowsLogo } from '@/components/brand/PlatformLogo'
import { PanelGround } from '@/components/onboarding/panels/PanelGround'
import { Button } from '@/components/ui/button'
import { IntervalToggle, UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { Page } from '../parts'
import { useMoney } from '../useMoney'
import { DesktopWindow, Phone, StoreListing } from './AppsDevices'
import { PlatformLogos } from './AppsParts'
import type { AppsPack } from './types'

export type AppsOfferProps = {
    brand: Brand
    // Billed by hand: the agency asks, Rerun's team turns the pack on.
    manual: boolean
    blockReason?: string
    pending: AppsPack | null
    onBuy: (pack: AppsPack, interval: BillingInterval, currency: Currency) => void
}

// One easing for every part of the price panel that changes with the offer picked.
const SWAP = { duration: 0.28, ease: [0.22, 1, 0.36, 1] } as const

// Tailwind's `md:` starts at 768px.
const BELOW_MD = '(max-width: 767.98px)'

function savedCents(interval: BillingInterval, currency: Currency): number {
    return whiteLabelAppsPriceCents('mobile', interval, currency) + whiteLabelAppsPriceCents('desktop', interval, currency) - whiteLabelAppsPriceCents('pack', interval, currency)
}

export function AppsOffer(props: AppsOfferProps) {
    return (
        <Page flush>
            <Stage brand={props.brand} />
            <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-8">
                <Offers {...props} />
            </div>
        </Page>
    )
}

// A store or a system named in the lead, with its mark, as the landing's hero names the subscriptions.
function Mark({ logo, children }: { logo: ReactNode; children: ReactNode }) {
    return (
        <span className="inline-flex items-baseline gap-1.5 font-medium whitespace-nowrap text-white">
            <span className="size-[1.05em] self-center [&>svg]:size-full">{logo}</span>
            {children}
        </span>
    )
}

function Headline({ brand, className }: { brand: Brand; className?: string }) {
    const t = useTranslations('organization.apps.offer')
    return (
        <div className={cn('space-y-3', className)}>
            <h2 className="text-3xl font-medium tracking-tight text-balance sm:text-5xl">{t('title', { name: brand.name })}</h2>
            <p className="text-base text-balance text-white/75 sm:text-lg">
                {t.rich('lead', {
                    appStore: chunks => <Mark logo={<AppStoreLogo />}>{chunks}</Mark>,
                    googlePlay: chunks => <Mark logo={<GooglePlayLogo />}>{chunks}</Mark>,
                    mac: chunks => <Mark logo={<PlatformLogo platform="mac" className="text-white" />}>{chunks}</Mark>,
                    windows: chunks => <Mark logo={<WindowsLogo />}>{chunks}</Mark>,
                })}
            </p>
        </div>
    )
}

// The onboarding's grain behind the devices. Its shader reads WebGL from the document: drawn on the client only.
function Ground() {
    const mounted = useClientValue(() => true, false)
    return mounted ? <PanelGround /> : null
}

// Their product on a stage, as their clients will hold it: the desktop app, the phone in front of it. It
// runs edge to edge of the panel, above the offers. Below `md` the desktop window is hidden, so its
// preview is never loaded there.
function Stage({ brand }: { brand: Brand }) {
    const narrow = useResolvedIsMobile(BELOW_MD)
    return (
        <section className="relative isolate overflow-hidden bg-neutral-950 px-6 pt-10 text-white sm:px-10 sm:pt-16">
            <Ground />
            <Headline brand={brand} className="relative z-10 mx-auto max-w-2xl text-center" />
            <div className="relative mx-auto mt-10 h-[500px] max-w-5xl sm:mt-14 sm:h-[560px]">
                <div className="absolute top-8 left-0 hidden w-[80%] md:block">{narrow === false && <DesktopWindow brand={brand} />}</div>
                <Phone brand={brand} className="absolute top-0 right-[2%] w-64 max-md:right-auto max-md:left-1/2 max-md:-translate-x-1/2 sm:w-72" />
                <StoreListing brand={brand} className="absolute bottom-12 -left-8 z-10 max-md:hidden" />
            </div>
        </section>
    )
}

// The offer picked on the left, what it holds and its button on the right.
function Offers({ manual, blockReason, pending, onBuy }: AppsOfferProps) {
    const { currency, setCurrency } = useCurrency()
    const t = useTranslations('organization.apps.offer')
    const money = useMoney()
    const [chosen, setChosen] = useState<AppsPack>('pack')
    const [interval, setBillingInterval] = useState<BillingInterval>('yearly')
    return (
        <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-2xl font-medium tracking-tight">{t('choose')}</h2>
                <div className="flex flex-wrap items-center gap-3">
                    {setCurrency && <CurrencyPicker value={currency} onChange={setCurrency} disabled={pending !== null} />}
                    <IntervalToggle value={interval} onChange={setBillingInterval} yearlyBadge={t('setupOffered')} />
                </div>
            </div>
            <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div role="radiogroup" aria-label={t('choose')} className="space-y-2">
                    {WHITE_LABEL_APPS_PACKS.map(pack => {
                        const selected = pack === chosen
                        return (
                            <button key={pack} type="button" role="radio" aria-checked={selected} onClick={() => setChosen(pack)} className="relative flex w-full items-center gap-4 rounded-2xl p-4 text-start ring-1 ring-border transition-colors hover:bg-accent/40">
                                {selected && <BorderBeam animated pattern="arcs" tone="white" glow width={1} duration={8} />}
                                <RadioDot on={selected} />
                                <span className="min-w-0 flex-1 space-y-1.5">
                                    <span className={cn('flex flex-wrap items-center gap-2 font-medium', selected ? 'text-foreground' : 'text-muted-foreground')}>
                                        {t(`packs.${pack}`)}
                                        {pack === 'pack' && <SaveBadge interval={interval} />}
                                    </span>
                                    <PlatformLogos platforms={PACK_PLATFORMS[pack]} />
                                </span>
                                <span className="shrink-0 text-sm tabular-nums">{t(interval === 'monthly' ? 'pricePerMonth' : 'pricePerYear', { amount: money(whiteLabelAppsPriceCents(pack, interval, currency)) })}</span>
                            </button>
                        )
                    })}
                </div>
                <div className="flex flex-col gap-6 rounded-3xl bg-muted/60 p-6 sm:p-8">
                    <div>
                        <AnimatePresence mode="popLayout" initial={false}>
                            <motion.p key={chosen} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={SWAP} className="text-sm text-muted-foreground">
                                {t(`packs.${chosen}`)}
                            </motion.p>
                        </AnimatePresence>
                        <p className="mt-1 text-4xl font-medium tracking-tight tabular-nums">
                            <UsdFlow cents={whiteLabelAppsPriceCents(chosen, interval, currency)} />
                            <span className="ms-1.5 text-base font-normal tracking-normal text-muted-foreground">{t(interval === 'monthly' ? 'perMonth' : 'perYear')}</span>
                        </p>
                    </div>
                    <ul>
                        <AnimatePresence initial={false}>
                            {PACK_PLATFORMS[chosen].map(platform => (
                                <motion.li key={platform} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={SWAP} className="overflow-hidden">
                                    <span className="flex items-center gap-3 pb-3 text-sm">
                                        <PlatformLogo platform={platform} className="size-4 shrink-0" />
                                        {t(`included.${platform}`)}
                                    </span>
                                </motion.li>
                            ))}
                        </AnimatePresence>
                        <motion.li layout transition={SWAP} className="flex items-center gap-3 text-sm text-muted-foreground">
                            <GlassStatus size="xs" />
                            <AnimatePresence mode="popLayout" initial={false}>
                                <motion.span key={interval} {...MOTION.fade}>
                                    {interval === 'monthly' ? t('setupOnce', { amount: money(whiteLabelAppsSetupCents(chosen, currency)) }) : t.rich('setup', { amount: money(whiteLabelAppsSetupCents(chosen, currency)), strike: chunks => <s>{chunks}</s> })}
                                </motion.span>
                            </AnimatePresence>
                        </motion.li>
                        <AnimatePresence initial={false}>
                            {interval === 'monthly' && (
                                <motion.li key="commitment" {...MOTION.collapse} className="overflow-hidden">
                                    <span className="flex items-center gap-3 pt-3 text-sm text-muted-foreground">
                                        <GlassStatus size="xs" />
                                        {t('commitment', { months: WHITE_LABEL_APPS_COMMITMENT_MONTHS })}
                                    </span>
                                </motion.li>
                            )}
                        </AnimatePresence>
                    </ul>
                    <TooltipDisabledReason reason={blockReason}>
                        <Button size="lg" className="mt-auto w-full" disabled={!!blockReason || (pending !== null && pending !== chosen)} loading={pending === chosen} onClick={() => onBuy(chosen, interval, currency)}>
                            {t(manual ? 'ask' : 'buy')}
                        </Button>
                    </TooltipDisabledReason>
                </div>
            </div>
        </section>
    )
}

function SaveBadge({ interval }: { interval: BillingInterval }) {
    const { currency } = useCurrency()
    const t = useTranslations('organization.apps.offer')
    const money = useMoney()
    return (
        <Badge size="xs" tone="green">
            {t(interval === 'monthly' ? 'savePerMonth' : 'save', { amount: money(savedCents(interval, currency)) })}
        </Badge>
    )
}
