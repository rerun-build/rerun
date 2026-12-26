'use client'

import { needsYou } from '@rerun/contracts'
import type { InboxEntry } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { inboxCount } from '@/lib/notifications/inbox-count'
import { ArchiveIcon, XIcon } from '@/lib/icons'

type InboxMarkAllMenuProps<T extends InboxEntry> = {
    items: T[]
    /** What only informs (errors, mentions): the requests waiting on an answer stay. */
    onMarkRead: (items: T[]) => void
    /** Everything, the requests waiting on an answer included. */
    onClearAll: (items: T[]) => void
    /** Up while the menu or its confirmation is: the card around them must not close on their clicks. */
    onBusyChange?: (busy: boolean) => void
}

// Behind the archive at the top of the inbox: what only informs leaves at once, the requests waiting on an answer only after a confirmation.
export function InboxMarkAllMenu<T extends InboxEntry>({ items, onMarkRead, onClearAll, onBusyChange }: InboxMarkAllMenuProps<T>) {
    const t = useTranslations('notifications.inbox.markAll')
    const [menuOpen, setMenuOpen] = useState(false)
    const [confirming, setConfirming] = useState<T[] | null>(null)
    // Frozen when the menu opens: what leaves is what was counted, and the closing menu does not count down to zero.
    const [listed, setListed] = useState<T[]>([])
    // Kept while the dialog fades out.
    const [confirmed, setConfirmed] = useState<T[]>([])
    const informative = listed.filter(item => !needsYou(item.status))
    const requests = listed.length - informative.length

    const busy = menuOpen || confirming !== null
    const reportBusy = useRef(onBusyChange)
    useEffect(() => {
        reportBusy.current = onBusyChange
    })
    useEffect(() => {
        reportBusy.current?.(busy)
    }, [busy])
    // The last row leaving the inbox unmounts the menu before it reports that it closed.
    useEffect(() => () => reportBusy.current?.(false), [])

    if (items.length === 0 && !busy) return null

    const label = t('label')
    return (
        <>
            <DropdownMenu
                onOpenChange={open => {
                    if (open) setListed(items)
                    setMenuOpen(open)
                }}
            >
                <TooltipLabeled label={label}>
                    <DropdownMenuTrigger asChild>
                        {/* The focus that comes back when the menu closes would open the tooltip again, over the list. */}
                        <Button size="icon-sm" variant="outline" aria-label={label} onFocus={event => event.preventDefault()}>
                            <ArchiveIcon className="size-3.5" />
                        </Button>
                    </DropdownMenuTrigger>
                </TooltipLabeled>
                <DropdownMenuContent align="end" className="w-max max-w-[calc(100vw-2rem)]">
                    <DropdownMenuItem
                        disabled={informative.length === 0}
                        onSelect={() => {
                            onMarkRead(informative)
                        }}
                    >
                        <ArchiveIcon />
                        {informative.length > 0 ? t('markRead', { count: inboxCount(informative) }) : t('nothingToMark')}
                    </DropdownMenuItem>
                    {requests > 0 && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => {
                                    setConfirmed(listed)
                                    setConfirming(listed)
                                }}
                            >
                                <XIcon />
                                {t('clearAll', { count: requests })}
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog open={confirming !== null} onOpenChange={open => !open && setConfirming(null)} title={t('confirmTitle')} description={t('confirmDescription', { count: confirmed.filter(item => needsYou(item.status)).length })} confirmLabel={t('confirm')} onConfirm={() => onClearAll(confirmed)} />
        </>
    )
}
