'use client'

import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import type { ChangelogEntryView } from '@/app/api/_actions/changelog.actions'
import { Button } from '@/components/ui/button'
import { XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { cornerEntries, useChangelogStore } from '@/stores/changelog.store'

type WhatsNewCornerProps = {
    /** Unread entries, newest first. The card shows the newest, the others stack behind it. */
    entries: ChangelogEntryView[]
    onOpen: () => void
    onDismiss: () => void
    className?: string
}

/** The unread updates of the changelog store, waiting in a corner of the app until opened or dismissed. */
export function WhatsNewCornerCard({ className }: { className?: string }) {
    const entries = useChangelogStore(state => state.entries)
    const open = useChangelogStore(state => state.open)
    const shown = useMemo(() => cornerEntries({ entries, open }), [entries, open])
    return <WhatsNewCorner entries={shown} onOpen={useChangelogStore.getState().openUnread} onDismiss={useChangelogStore.getState().dismiss} className={className} />
}

// The announcement waits in a corner instead of opening a dialog over the app: it is read when the
// person chooses to, and closing it marks it read like the dialog does.
export function WhatsNewCorner({ entries, onOpen, onDismiss, className }: WhatsNewCornerProps) {
    const t = useTranslations('changelog.corner')
    const reducedMotion = usePrefersReducedMotion()
    const entry = entries[0]
    if (!entry) return null
    const others = entries.length - 1
    // The banner is 16:9 like the card. An entry published without one falls back on its dialog visual.
    const light = entry.bannerUrl ?? entry.imageUrl
    const dark = entry.bannerUrl ? entry.bannerDarkUrl : entry.imageDarkUrl

    return (
        <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.94 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            style={{ transformOrigin: 'bottom left' }}
            className={cn('relative w-[min(18rem,calc(100cqw-2rem))]', className)}
        >
            {others > 1 && <span aria-hidden className="absolute inset-x-5 -top-2.5 bottom-2.5 rounded-xl border border-border bg-card shadow-sm" />}
            {others > 0 && <span aria-hidden className="absolute inset-x-2.5 -top-[5px] bottom-[5px] rounded-xl border border-border bg-card shadow-sm" />}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
                <button type="button" onClick={onOpen} className="block w-full text-start transition-colors hover:bg-accent">
                    {(light || dark) && (
                        <span className="block aspect-video overflow-hidden border-b border-border bg-muted/30">
                            {light ? <img src={light} alt="" className={cn('size-full object-cover', dark && 'dark:hidden')} /> : null}
                            {dark ? <img src={dark} alt="" className={cn('size-full object-cover', light && 'hidden dark:block')} /> : null}
                        </span>
                    )}
                    <span className={cn('line-clamp-2 p-3 text-sm font-medium text-balance text-foreground', !light && !dark && 'pe-10')}>{entry.title}</span>
                </button>
                <Button variant="ghost" size="icon-xs" aria-label={t('dismiss')} onClick={onDismiss} className="absolute top-2 end-2 rounded-full bg-card shadow-sm ring-1 ring-border hover:bg-card">
                    <XIcon />
                </Button>
            </div>
        </motion.div>
    )
}
