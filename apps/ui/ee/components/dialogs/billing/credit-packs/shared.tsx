'use client'

import { CREDIT_PACK_OFFERS_USD, CREDIT_USD_PER_PACK } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { CSSProperties, ReactNode } from 'react'

import { cn } from '@/lib/utils'

export type CreditPackUsd = (typeof CREDIT_PACK_OFFERS_USD)[number]

export const FEATURED_PACK_USD: CreditPackUsd = 50

export const packsOfUsd = (amount: CreditPackUsd) => amount / CREDIT_USD_PER_PACK

// One hue per pack, from blue to pink as the amount grows: a decorative palette, not a state.
export type PackColors = { light: string; base: string; deep: string }

export const PACK_COLORS: Record<CreditPackUsd, PackColors> = {
    10: { light: '#9fd8ff', base: '#3a8dff', deep: '#1d4ed8' },
    20: { light: '#b9c2ff', base: '#5d66f8', deep: '#3730c4' },
    50: { light: '#d4bfff', base: '#7c4dff', deep: '#4c1dcc' },
    100: { light: '#ebbcff', base: '#a744f0', deep: '#6b1bb5' },
    200: { light: '#ffbdf3', base: '#d83fcf', deep: '#921a93' },
    500: { light: '#ffc0d6', base: '#f2478d', deep: '#b51a59' },
}

// The fat white figure with a dark outline of a sticker, sized by its container.
export function StickerFigure({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
    return (
        <span
            className={cn('font-black tracking-tighter text-white italic tabular-nums', className)}
            style={{ WebkitTextStroke: '0.16em rgb(14 9 38 / 0.92)', paintOrder: 'stroke fill', textShadow: '0 0.07em 0 rgb(14 9 38 / 0.92)', ...style }}
        >
            {children}
        </span>
    )
}

export function PopularBadge({ className }: { className?: string }) {
    const t = useTranslations('billing.tiles.credits')
    return (
        <Badge size="sm" tone="brand" className={cn('bg-brand! font-semibold tracking-wide uppercase [--badge-fg:#fff]!', className)}>
            {t('popular')}
        </Badge>
    )
}
