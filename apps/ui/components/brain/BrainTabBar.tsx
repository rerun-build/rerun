'use client'

import { Button } from '@/components/ui/button'
import { SearchIcon, XIcon, type LucideIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useUiDirection } from '@rerun/ui/locale'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { useScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

const GLIDE = { type: 'spring', bounce: 0, duration: 0.3 } as const
const STILL = { duration: 0 } as const

// A spring without bounce, and no movement at all for someone who asked for less of it.
function useGlide() {
    const reduce = usePrefersReducedMotion()
    return reduce ? STILL : GLIDE
}

type BrainTab<T extends string> = { value: T; label: string; icon: LucideIcon; dot?: boolean }

// Notion's top bar: only the open tab spells its name, and the magnifier at its end turns into the
// search field, over the tabs, until it is closed.
export function BrainTabBar<T extends string>({
    tabs,
    value,
    onPick,
    label,
    searchShown,
    search,
    onOpenSearch,
    onCloseSearch,
}: {
    tabs: BrainTab<T>[]
    value: T
    onPick: (value: T) => void
    label: string
    searchShown: boolean
    search: ReactNode
    onOpenSearch: () => void
    onCloseSearch: () => void
}) {
    const t = useTranslations('brain.sidebar')
    const transition = useGlide()
    const rtl = useUiDirection() === 'rtl'
    const pillId = useId()
    const [row, setRow] = useState<HTMLDivElement | null>(null)
    const fade = useScrollFade(row, { axis: 'x', fadeSize: 20 })
    const barRef = useRef<HTMLDivElement>(null)
    const magnifierRef = useRef<HTMLButtonElement>(null)
    const wasShown = useRef(searchShown)
    // Closed by × or Escape, the focus would fall on the page: it goes back to the magnifier. Closed
    // by clicking elsewhere, it stays where it went.
    useEffect(() => {
        const closed = wasShown.current && !searchShown
        wasShown.current = searchShown
        if (!closed) return
        const focused = document.activeElement
        if (!focused || focused === document.body || barRef.current?.contains(focused)) magnifierRef.current?.focus()
    }, [searchShown])

    return (
        <div ref={barRef} className="relative flex h-8 items-center max-sm:h-9">
            <AnimatePresence initial={false} mode="popLayout">
                {searchShown ? (
                    <motion.div
                        key="search"
                        className="flex min-w-0 flex-1 items-center gap-1"
                        initial={{ opacity: 0, clipPath: rtl ? 'inset(0 80% 0 0 round 8px)' : 'inset(0 0 0 80% round 8px)' }}
                        animate={{ opacity: 1, clipPath: 'inset(0 0 0 0 round 8px)' }}
                        exit={{ opacity: 0 }}
                        transition={transition}
                    >
                        <div className="min-w-0 flex-1">{search}</div>
                        <Button size="icon-sm" variant="ghost" onClick={onCloseSearch} aria-label={t('closeSearch')} title={t('closeSearch')} className="shrink-0 max-sm:size-9">
                            <XIcon />
                        </Button>
                    </motion.div>
                ) : (
                    <motion.div key="tabs" className="flex min-w-0 flex-1 items-center gap-1" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transition}>
                        <div ref={setRow} role="tablist" aria-label={label} className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" style={{ maskImage: fade, WebkitMaskImage: fade }}>
                            {tabs.map(({ value: tab, label: name, icon: Glyph, dot }) => {
                                const active = tab === value
                                return (
                                    <motion.button
                                        key={tab}
                                        layout="position"
                                        transition={transition}
                                        type="button"
                                        role="tab"
                                        aria-selected={active}
                                        aria-label={name}
                                        title={active ? undefined : name}
                                        onClick={() => !active && onPick(tab)}
                                        className={cn(
                                            'relative flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:h-9 max-sm:min-w-9',
                                            active ? 'text-sm font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                                        )}
                                    >
                                        {active && <motion.span layoutId={pillId} transition={transition} className="absolute inset-0 rounded-lg bg-accent" />}
                                        <span className="relative flex">
                                            <Glyph className="size-4 shrink-0" />
                                            {dot && !active && <span className="absolute -end-1 -top-1 size-2 rounded-full bg-destructive ring-2 ring-background" />}
                                        </span>
                                        <AnimatePresence initial={false}>
                                            {active && (
                                                <motion.span
                                                    key="label"
                                                    initial={{ opacity: 0, width: 0 }}
                                                    animate={{ opacity: 1, width: 'auto' }}
                                                    exit={{ opacity: 0, width: 0 }}
                                                    transition={transition}
                                                    className="relative overflow-hidden whitespace-nowrap ps-1.5"
                                                >
                                                    {name}
                                                </motion.span>
                                            )}
                                        </AnimatePresence>
                                    </motion.button>
                                )
                            })}
                        </div>
                        <Button ref={magnifierRef} size="icon-sm" variant="ghost" onClick={onOpenSearch} aria-label={t('searchLabel')} title={t('searchLabel')} className="shrink-0 max-sm:size-9">
                            <SearchIcon />
                        </Button>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}

// What a tab lists, coming in softly when the tab changes.
export function BrainTabPanel({ tab, children }: { tab: string; children: ReactNode }) {
    const transition = useGlide()
    return (
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={transition}>
            {children}
        </motion.div>
    )
}
