'use client'

import { usePriceText } from '@/hooks/usePriceText'
import { CREDIT_PACK_OFFERS_USD, creditsFromUsd } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { BorderBeam } from '@rerun/ui'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { Loader2Icon } from '@/lib/icons'

import { BuddyToken } from './art'
import { FEATURED_PACK_USD, PACK_COLORS, PopularBadge, StickerFigure, type CreditPackUsd } from './shared'

type ShowcasePacksProps = {
    onPay: (amount: CreditPackUsd) => void
    // What each pack charges today, in cents, tax and customer balance included: the list price otherwise.
    prices: Record<CreditPackUsd, number>
    paying?: CreditPackUsd | null
    // Until the prices are known: the buttons wait, with no reason to give.
    disabled?: boolean
    disabledReason?: string
    error?: string | null
    // The terms to accept when the card on file is charged here, not on a Stripe page.
    consent?: ReactNode
}

// A shop window: each pack a glossy tile in its hue with a glass Buddy floating in it and its credits as a
// sticker, then its own pay button, which carries the price.
export function ShowcasePacks({ onPay, prices, paying, disabled, disabledReason, error, consent }: ShowcasePacksProps) {
    const money = usePriceText()
    const t = useTranslations('billing.tiles.credits')
    const locale = useLocale()
    return (
        <div className="flex flex-col gap-4">
            {consent}
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 @xl:grid-cols-3">
                {CREDIT_PACK_OFFERS_USD.map(amount => {
                    const colors = PACK_COLORS[amount]
                    const featured = amount === FEATURED_PACK_USD
                    return (
                        <div key={amount} className="flex flex-col gap-3">
                            <div className="@container relative rounded-2xl">
                                {featured && <PopularBadge className="absolute -top-2.5 left-1/2 z-20 -translate-x-1/2" />}
                                <div
                                    className="relative isolate flex aspect-square flex-col overflow-hidden rounded-2xl p-[5cqw] pt-[8cqw] text-white"
                                    style={{
                                        background: `linear-gradient(160deg, ${colors.light} 0%, ${colors.base} 52%, ${colors.deep} 100%)`,
                                        boxShadow: `0 0 0 1px rgb(255 255 255 / 0.3) inset, 0 14px 34px -14px ${colors.base}`,
                                    }}
                                >
                                    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.07)_0_9px,transparent_9px_18px)]" />
                                    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/30 to-transparent" />
                                    <span className="relative z-10 flex flex-col items-end self-end leading-none">
                                        <StickerFigure className="text-[15cqw] leading-[0.9]">{formatNumber(creditsFromUsd(amount), locale)}</StickerFigure>
                                        <StickerFigure className="text-[7cqw] tracking-wide not-italic uppercase">{t('creditsWord', { count: creditsFromUsd(amount) })}</StickerFigure>
                                    </span>
                                    <span className="relative z-10 flex flex-1 items-center justify-center">
                                        <BuddyToken colors={colors} className="w-[52%]" />
                                    </span>
                                </div>
                                {featured && <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} className="z-10" />}
                            </div>
                            <TooltipDisabledReason reason={disabledReason} className="mt-auto w-full">
                                <Button className="w-full" variant={featured ? 'default' : 'outline'} disabled={disabled || !!disabledReason || !!paying} onClick={() => onPay(amount)}>
                                    {paying === amount && <Loader2Icon className="animate-spin" />}
                                    {t('payAmount', { amount: money(prices[amount]) })}
                                </Button>
                            </TooltipDisabledReason>
                        </div>
                    )
                })}
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    )
}
