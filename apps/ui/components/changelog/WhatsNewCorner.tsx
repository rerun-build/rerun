'use client'

import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import type { ChangelogEntryView } from '@/lib/changelog/feed.server'
import { CornerCard } from '@/components/layout/CornerCard'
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
    const entry = entries[0]
    if (!entry) return null
    const others = entries.length - 1
    // The banner is 16:9 like the card. An entry published without one falls back on its dialog visual.
    const light = entry.bannerUrl ?? entry.imageUrl
    const dark = entry.bannerUrl ? entry.bannerDarkUrl : entry.imageDarkUrl

    return (
        <CornerCard
            onOpen={onOpen}
            onDismiss={onDismiss}
            dismissLabel={t('dismiss')}
            className={className}
            behind={
                <>
                    {others > 1 && <span aria-hidden className="absolute inset-x-5 -top-2.5 bottom-2.5 rounded-xl border border-border bg-card shadow-sm" />}
                    {others > 0 && <span aria-hidden className="absolute inset-x-2.5 -top-[5px] bottom-[5px] rounded-xl border border-border bg-card shadow-sm" />}
                </>
            }
        >
            {(light || dark) && (
                <span className="block aspect-video overflow-hidden border-b border-border bg-muted/30">
                    {light ? <img src={light} alt="" className={cn('size-full object-cover', dark && 'dark:hidden')} /> : null}
                    {dark ? <img src={dark} alt="" className={cn('size-full object-cover', light && 'hidden dark:block')} /> : null}
                </span>
            )}
            <span className={cn('line-clamp-2 p-3 text-sm font-medium text-balance text-foreground', !light && !dark && 'pe-10')}>{entry.title}</span>
        </CornerCard>
    )
}
