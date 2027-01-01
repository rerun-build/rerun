'use client'

import { formatCredits, MICROS_PER_CREDIT } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { KIND_FILL, KindLegend, Swatch } from '@/ee/components/dialogs/billing/credit-usage/parts'
import { dayLabel, periodDayCount, type CreditBalance, type CreditUsage } from '@/ee/lib/billing/credit-usage'
import { shortDate } from '@/ee/lib/billing/dates'
import { cn } from '@/lib/utils'

const HEIGHT = 144
const HEADROOM = 1.08

// The busiest day rounded up to a round number of credits, the top line of the grid.
function roundCeiling(micros: number) {
    const credits = Math.max(micros / MICROS_PER_CREDIT, 1)
    const power = 10 ** Math.floor(Math.log10(credits))
    const step = [1, 2, 2.5, 5, 10].find(each => each * power >= credits) ?? 10
    return step * power * MICROS_PER_CREDIT
}

function value(chunks: ReactNode) {
    return <span className="font-medium text-foreground tabular-nums">{chunks}</span>
}

// Past this share of the width, the card under the pointer opens toward the middle instead of over the bar.
const EDGE = 18

export function CreditsBars({ balance, usage }: { balance: CreditBalance; usage: CreditUsage }) {
    const locale = useLocale()
    const t = useTranslations('billing')
    const [hover, setHover] = useState<number | null>(null)
    const days = usage.days
    const slots = periodDayCount(usage)
    const ceiling = roundCeiling(Math.max(...days.map(day => day.aiMicros + day.dataMicros), 1))
    const top = ceiling * HEADROOM
    const share = (micros: number) => `${(micros / top) * 100}%`
    const centerOf = (index: number) => ((index + 0.5) / slots) * 100
    const todayAt = centerOf(days.length - 1)
    const day = hover !== null ? days[hover] : null
    const at = hover !== null ? centerOf(hover) : 0

    return (
        <motion.figure {...MOTION.fade} className="flex flex-col gap-3">
            <figcaption className="text-xs text-muted-foreground">{t('usage.chart.perDay')}</figcaption>
            <div className="relative" style={{ height: HEIGHT }}>
                {[ceiling / 2, ceiling].map(micros => (
                    <span key={micros} aria-hidden className="absolute inset-x-0 flex items-center gap-2" style={{ bottom: share(micros) }}>
                        <span className="flex-1 border-t border-dashed border-border" />
                        <span className="w-8 translate-y-px text-end text-[10px] leading-none text-muted-foreground tabular-nums">{formatCredits(micros, locale)}</span>
                    </span>
                ))}
                <div dir="ltr" className="absolute inset-y-0 start-0 end-10 flex items-end gap-[3px] border-b border-border" onMouseLeave={() => setHover(null)}>
                    {Array.from({ length: slots }, (_, index) => {
                        const entry = days[index]
                        const spent = entry ? entry.aiMicros + entry.dataMicros : 0
                        return (
                            <div key={index} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end" onMouseEnter={() => setHover(entry ? index : null)}>
                                {entry && spent > 0 ? (
                                    <div
                                        className={cn('flex w-full max-w-2.5 flex-col gap-[2px] transition-[opacity,height] duration-(--motion-fast) ease-standard', hover !== null && hover !== index && 'opacity-35')}
                                        style={{ height: share(spent) }}
                                    >
                                        {entry.dataMicros > 0 && <div className={cn('min-h-[2px] rounded-t-[4px]', KIND_FILL.data)} style={{ flexGrow: entry.dataMicros }} />}
                                        {entry.aiMicros > 0 && <div className={cn('min-h-[2px]', entry.dataMicros === 0 && 'rounded-t-[4px]', KIND_FILL.ai)} style={{ flexGrow: entry.aiMicros }} />}
                                    </div>
                                ) : (
                                    <div className={cn('mb-1 size-1 rounded-full', entry ? 'bg-muted-foreground/30' : 'bg-muted-foreground/20')} />
                                )}
                            </div>
                        )
                    })}
                    {day && (
                        <div
                            className={cn('pointer-events-none absolute z-10 flex flex-col gap-1 rounded-lg bg-popover px-2.5 py-2 text-xs whitespace-nowrap shadow-md ring-1 ring-border', at > EDGE && at < 100 - EDGE && '-translate-x-1/2')}
                            style={{ bottom: `calc(${share(day.aiMicros + day.dataMicros)} + 0.5rem)`, ...(at <= EDGE ? { left: 0 } : at >= 100 - EDGE ? { right: 0 } : { left: `${at}%` }) }}
                        >
                            <span className="font-medium">{dayLabel(day.day, locale)}</span>
                            <span className="flex items-center gap-1.5 text-muted-foreground">
                                <Swatch kind="ai" />
                                {t.rich('usage.chart.ai', { figure: formatCredits(day.aiMicros, locale), value })}
                            </span>
                            <span className="flex items-center gap-1.5 text-muted-foreground">
                                <Swatch kind="data" />
                                {t.rich('usage.chart.data', { figure: formatCredits(day.dataMicros, locale), value })}
                            </span>
                        </div>
                    )}
                </div>
            </div>
            <div dir="ltr" className="relative me-10 flex justify-between text-[10px] text-muted-foreground tabular-nums">
                <span dir="auto">{shortDate(usage.period.start, locale)}</span>
                {todayAt < 85 && (
                    <span className="absolute -translate-x-1/2 text-foreground" style={{ left: `${todayAt}%` }}>
                        {t('usage.chart.today')}
                    </span>
                )}
                <span dir="auto" className={cn(todayAt >= 85 && 'text-foreground')}>{todayAt >= 85 ? t('usage.chart.today') : shortDate(usage.period.end, locale)}</span>
            </div>
            <KindLegend balance={balance} />
        </motion.figure>
    )
}
