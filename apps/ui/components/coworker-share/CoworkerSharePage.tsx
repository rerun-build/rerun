'use client'

import { dayAndMonth, formatNumber } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { cardsOf, isStarting, jobOf, type CoworkerShareCardId, type CoworkerShareStats } from '@/lib/coworker-share/stats'
import { ChevronLeftIcon, ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { CoworkerShareCard } from './CoworkerShareCard'

const CARD_MS = 6000

// `offersMonth`: the sign-up goes through the sharer's referral link, which gives a month.
type PageProps = { stats: CoworkerShareStats; signUpHref: string; homeHref: string; offersMonth: boolean; pinned?: CoworkerShareCardId | null }

// The page a shared link opens (rerun.build/c/<slug>): the coworker's cards as a story, and the call
// to create yours with the month the sharer offers.
export function CoworkerSharePage({ stats, signUpHref, homeHref, offersMonth, pinned = null }: PageProps) {
    return (
        <div className="flex h-dvh flex-col bg-background">
            <TopBar homeHref={homeHref} />
            <main className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-[max(16px,env(safe-area-inset-bottom))] lg:hidden">
                <StoryPlayer stats={stats} pinned={pinned} className="flex-1" />
                <div className="mx-auto w-full max-w-md shrink-0">
                    <Actions stats={stats} signUpHref={signUpHref} offersMonth={offersMonth} stacked />
                </div>
            </main>
            <main className="mx-auto hidden min-h-0 w-full max-w-6xl flex-1 grid-cols-2 items-center gap-12 px-8 pb-8 lg:grid">
                <motion.div {...MOTION.rise} className="flex max-w-md flex-col gap-8">
                    <Intro stats={stats} />
                    <Actions stats={stats} signUpHref={signUpHref} offersMonth={offersMonth} homeHref={homeHref} />
                </motion.div>
                <StoryPlayer stats={stats} pinned={pinned} className="h-full max-h-[760px]" />
            </main>
        </div>
    )
}

// The link was turned off by its owner.
export function CoworkerShareGone({ signUpHref, homeHref }: { signUpHref: string; homeHref: string }) {
    const t = useTranslations('coworkerShare.page')
    return (
        <div className="flex h-dvh flex-col bg-background">
            <TopBar homeHref={homeHref} />
            <motion.main {...MOTION.rise} className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
                <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground">{t('goneTitle')}</h1>
                <Button size="lg" asChild>
                    <a href={signUpHref}>{t('create')}</a>
                </Button>
            </motion.main>
        </div>
    )
}

function TopBar({ homeHref }: { homeHref: string }) {
    const t = useTranslations('coworkerShare.page')
    const brand = useBrand()
    return (
        <header className="flex h-14 shrink-0 items-center justify-between px-4 md:px-8">
            <a href={homeHref} className="flex items-center gap-2">
                <BrandLogo size="sm" />
                <span className="text-base font-semibold text-foreground">{brand.name}</span>
            </a>
            <Button variant="ghost" size="sm" className="hidden md:inline-flex lg:hidden" asChild>
                <a href={homeHref}>{t('discover', { brand: brand.name })}</a>
            </Button>
        </header>
    )
}

function Intro({ stats }: { stats: CoworkerShareStats }) {
    const t = useTranslations('coworkerShare')
    const locale = useLocale()
    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm font-medium text-brand-text">{t('page.kicker', { owner: stats.owner })}</p>
            <h1 className="text-3xl font-semibold tracking-tight text-balance text-foreground lg:text-5xl">{t('page.title', { name: stats.name })}</h1>
            <p className="text-base text-pretty text-muted-foreground lg:text-lg">
                {isStarting(stats) ? t('page.bodyNew', { days: stats.days }) : t('page.body', { hours: formatNumber(stats.hours, locale), runs: stats.runs, since: dayAndMonth(stats.since, locale) })} {t('page.job', { title: t(`job.${jobOf(stats)}.title`) })}
            </p>
        </div>
    )
}

function Actions({ stats, signUpHref, offersMonth, homeHref, stacked }: { stats: CoworkerShareStats; signUpHref: string; offersMonth: boolean; homeHref?: string; stacked?: boolean }) {
    const t = useTranslations('coworkerShare.page')
    const brand = useBrand()
    return (
        <div className="flex flex-col gap-3">
            {offersMonth && (
                <div className={cn('flex items-center gap-3 rounded-2xl bg-muted/60', stacked ? 'px-3 py-2.5' : 'px-4 py-3')}>
                    <BrandLogo size="sm" compact className="shrink-0" />
                    <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{t('invite', { owner: stats.owner })}</p>
                        <p className="text-sm text-muted-foreground">{t('gift', { brand: brand.name })}</p>
                    </div>
                </div>
            )}
            <div className={cn('flex gap-2', stacked ? 'flex-col' : 'flex-wrap')}>
                <Button size="lg" className={cn(stacked && 'w-full')} asChild>
                    <a href={signUpHref}>{t('create')}</a>
                </Button>
                {homeHref && (
                    <Button size="lg" variant="outline" asChild>
                        <a href={homeHref}>{t('discover', { brand: brand.name })}</a>
                    </Button>
                )}
            </div>
        </div>
    )
}

function useBox() {
    const ref = useRef<HTMLDivElement>(null)
    const [box, setBox] = useState({ width: 0, height: 0 })
    useLayoutEffect(() => {
        const node = ref.current
        if (!node) return
        const observer = new ResizeObserver(([entry]) => setBox({ width: entry.contentRect.width, height: entry.contentRect.height }))
        observer.observe(node)
        return () => observer.disconnect()
    }, [])
    return { ref, box }
}

// Bars on top, a tap on the left third goes back, anywhere else goes on, and it plays on its own
// unless a card is pinned (a capture).
function StoryPlayer({ stats, pinned, className }: { stats: CoworkerShareStats; pinned: CoworkerShareCardId | null; className?: string }) {
    const t = useTranslations('coworkerShare')
    const cards = cardsOf(stats)
    const [index, setIndex] = useState(() => Math.max(0, pinned ? cards.indexOf(pinned) : 0))
    const { ref, box } = useBox()
    const height = Math.min(box.height, (box.width * 16) / 9)
    const width = (height * 9) / 16
    const go = useCallback((step: number) => setIndex(current => (current + step + cards.length) % cards.length), [cards.length])
    const card = cards[index]

    useEffect(() => {
        if (pinned) return
        const timer = window.setTimeout(() => go(1), CARD_MS)
        return () => window.clearTimeout(timer)
    }, [go, index, pinned])

    return (
        <div ref={ref} className={cn('relative flex min-h-0 items-center justify-center', className)} role="region" aria-roledescription="story" aria-label={t('page.story', { name: stats.name })}>
            {width > 0 && (
                <div className="relative overflow-hidden rounded-[20px] shadow-2xl ring-1 ring-black/10" style={{ width, height }}>
                    <AnimatePresence initial={false}>
                        <motion.div key={card} {...MOTION.fade} className="absolute inset-0">
                            <CoworkerShareCard card={card} stats={stats} style={{ width, height }} />
                        </motion.div>
                    </AnimatePresence>
                    <div className="absolute inset-x-3 top-3 flex gap-1" aria-hidden>
                        {cards.map((item, position) => (
                            <span key={item} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
                                <span
                                    key={`${item}-${index}`}
                                    className={cn('block h-full origin-left bg-white', position === index && !pinned && 'animate-[story-fill_linear_forwards]')}
                                    style={{ transform: position < index || (position === index && pinned) ? 'scaleX(1)' : 'scaleX(0)', animationDuration: `${CARD_MS}ms` }}
                                />
                            </span>
                        ))}
                    </div>
                    <button type="button" aria-label={t('page.previous')} onClick={() => go(-1)} className="absolute inset-y-0 start-0 w-1/3" />
                    <button type="button" aria-label={t('page.next')} onClick={() => go(1)} className="absolute inset-y-0 end-0 w-2/3" />
                </div>
            )}
            {width > 0 && (
                <>
                    <SideArrow side="start" label={t('page.previous')} onPress={() => go(-1)} offset={width / 2} />
                    <SideArrow side="end" label={t('page.next')} onPress={() => go(1)} offset={width / 2} />
                </>
            )}
            <style>{'@keyframes story-fill { from { transform: scaleX(0) } to { transform: scaleX(1) } }'}</style>
        </div>
    )
}

function SideArrow({ side, label, onPress, offset }: { side: 'start' | 'end'; label: string; onPress: () => void; offset: number }) {
    const Glyph = side === 'start' ? ChevronLeftIcon : ChevronRightIcon
    return (
        <button
            type="button"
            onClick={onPress}
            aria-label={label}
            className="absolute top-1/2 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-foreground ease-standard duration-(--motion-fast) hover:bg-accent md:flex"
            style={side === 'start' ? { insetInlineEnd: `calc(50% + ${offset + 16}px)` } : { insetInlineStart: `calc(50% + ${offset + 16}px)` }}
        >
            <Glyph className="size-4" />
        </button>
    )
}
