'use client'

import { FOREMAN_AGENT_ID, needsHuman, type SessionStatus, type SessionHistoryEntry } from '@rerun/contracts'
import { StatusDot } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useCallback, useRef, useState } from 'react'
import { toast as notify } from 'sonner'

import { clearGeneralConversationAction, renameSessionAction } from '@/app/api/_actions/session.actions'
import { ChatListRow, ChatsSkeleton, groupByDay } from '@/components/agent/sheet/AgentChatsList'
import { useSessionRename } from '@/components/agent/sheet/SessionRename'
import { ArchivedThreads, useThreadArchive } from '@/components/agent/sheet/ThreadArchive'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { useForemanName } from '@/hooks/useForemanName'
import { useLoadMoreOnScroll } from '@/hooks/useLoadMoreOnScroll'
import { useCountedUnseenSessionIds } from '@/hooks/useUnseenGroups'
import type { OlderThreads } from '@/components/foreman/useForemanThreads'
import { EllipsisIcon, HistoryIcon, MessageCircle, MessagesSquare, PlusIcon, Trash2Icon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

type ForemanHistoryProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    // A thread waits on the person: the button's dot.
    waiting: boolean
    entries: SessionHistoryEntry[]
    archived: SessionHistoryEntry[]
    archivedTotal: number
    /** The threads older than `entries`, read as the list scrolls. */
    older: OlderThreads
    /** The conversation on screen, null on General. */
    activeThreadId: string | null
    onOpenGeneral: () => void
    onOpenThread: (sessionId: string) => void
    onNewTask: () => void
    /** Archived or deleted: its tab closes, and the column goes back to General if it was on screen. */
    onThreadGone: (sessionId: string) => void
    /** A thread renamed, archived, restored or deleted: the list is read again. */
    onChanged: () => void
    /** This person's General once they spoke in it, null before: only then is there something to clear. */
    general: { id: string; status: SessionStatus } | null
    /** General is answering on screen: clearing it would cut the answer. */
    generalBusy: boolean
    /** General was cleared: the column opens on an empty one. */
    onGeneralCleared: () => void
    /** At the start of the bar over the chat, where a coworker keeps its conversations: their button, and the list opens under it. */
    inBar?: boolean
}

/** Every conversation with the Chief of Staff, under its button in the header: General pinned on top, its threads by day. */
export function ForemanHistory({ open, onOpenChange, waiting, entries: liveEntries, archived: archivedEntries, archivedTotal, older, activeThreadId, onOpenGeneral, onOpenThread, onNewTask, onThreadGone, onChanged, general, generalBusy, onGeneralCleared, inBar = false }: ForemanHistoryProps) {
    const t = useTranslations('foreman.history')
    const tThreads = useTranslations('foreman.threads')
    const tHeader = useTranslations('foreman.header')
    const tList = useTranslations('agent.agentChatsList')
    const locale = useLocale()
    // As a coworker's list: every thread, or the ones waiting on the person.
    const [filter, setFilter] = useState<'all' | 'needs'>('all')
    const unseenIds = useCountedUnseenSessionIds(FOREMAN_AGENT_ID)
    const generalUnseen = !!general && unseenIds.has(general.id)
    const threadArchive = useThreadArchive({ live: liveEntries, archived: archivedEntries, archivedTotal, onGone: onThreadGone, onSettled: onChanged })
    const threads = threadArchive
    const entries = threads.live
    const rename = useSessionRename(async (engineSessionId, title) => {
        const entry = entries.find(candidate => candidate.engineSessionId === engineSessionId)
        if (!entry?.id) return false
        const renamed = await renameSessionAction(entry.id, title)
        if (renamed) onChanged()
        return renamed
    })
    const waitingEntries = entries.filter(entry => needsHuman(entry.status))
    const days = groupByDay(filter === 'needs' ? waitingEntries : entries, locale)
    const onClose = () => onOpenChange(false)
    const scrollRef = useRef<HTMLDivElement | null>(null)
    const sentinelRef = useRef<HTMLDivElement | null>(null)
    // The list mounts in the popover's portal after the render that opens it: the bottom is watched
    // once it is there.
    const [sentinelMounted, setSentinelMounted] = useState(false)
    const holdSentinel = useCallback((node: HTMLDivElement | null) => {
        sentinelRef.current = node
        setSentinelMounted(node !== null)
    }, [])
    useLoadMoreOnScroll({ sentinelRef, rootRef: scrollRef, enabled: sentinelMounted && filter === 'all' && older.olderLeft && !older.loading && !older.failed, loaded: entries.length, loadMore: older.loadOlder })

    const errorText = useErrorText()
    const foremanName = useForemanName()
    const [confirmingClear, setConfirmingClear] = useState(false)
    const [clearing, setClearing] = useState(false)
    const clearLockedReason = !general ? t('clearEmpty') : generalBusy || general.status === 'working' ? t('clearBusy') : !threads.deletable ? t('clearOutdated') : undefined
    const clearGeneral = async () => {
        if (!general) return
        setClearing(true)
        try {
            const result = await clearGeneralConversationAction(general.id).catch(() => ({ ok: false as const, error: '' }))
            if (!result.ok) return void notify.error(errorText(result))
            notify(t('cleared'))
            onGeneralCleared()
            onChanged()
        } finally {
            setClearing(false)
            setConfirmingClear(false)
        }
    }
    const pick = (action: () => void) => () => {
        action()
        onClose()
    }

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <TooltipLabeled label={tHeader('conversations')} side="bottom">
                <PopoverTrigger asChild>
                    {inBar ? (
                        <Button variant="ghost" size="icon-sm" aria-label={tHeader('conversations')} className={cn(open && 'bg-accent')}>
                            <span className="relative flex">
                                <MessageCircle className="size-4" />
                                {waiting && <span aria-hidden className="absolute -top-1 -end-1 size-2 rounded-full bg-destructive ring-2 ring-background" />}
                            </span>
                        </Button>
                    ) : (
                        <Button variant="ghost" size="icon-sm" aria-label={tHeader('conversations')} className="relative">
                            <HistoryIcon className="size-3.5" />
                            {waiting && <span aria-hidden className="absolute top-1 end-1 size-1.5 rounded-full bg-warning" />}
                        </Button>
                    )}
                </PopoverTrigger>
            </TooltipLabeled>
            {/* A React child of the header, whose pointer down drags the column and resizes its sheet: a press in the list stops here. */}
            <PopoverContent align="end" onPointerDown={event => event.stopPropagation()} className="max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[min(360px,calc(100vw-1.5rem))] gap-0 overflow-hidden p-0">
                <div className="relative flex min-h-0 flex-col">
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 pt-3 pb-1">
                        <span className="flex items-center gap-2 ps-1 text-sm font-semibold">
                            <MessageCircle className="size-4 text-muted-foreground" />
                            {t('title')}
                        </span>
                        <div className="flex items-center gap-1.5">
                            <Button variant="outline" size="sm" onClick={pick(onNewTask)}>
                                <PlusIcon className="size-3.5" />
                                {tHeader('newConversation')}
                            </Button>
                            <Button aria-label={t('close')} variant="ghost" size="icon-sm" onClick={onClose}>
                                <XIcon className="size-4" />
                            </Button>
                        </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-1.5">
                        <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>
                            {tList('filters.all')}
                        </Chip>
                        <Chip selected={filter === 'needs'} onClick={() => setFilter('needs')}>
                            {tList('filters.needs')} <span className={cn('ms-1 tabular-nums', filter === 'needs' ? 'text-background/60' : 'text-muted-foreground/70')}>{waitingEntries.length}</span>
                        </Chip>
                    </div>
                    <div ref={scrollRef} className="min-h-0 space-y-0.5 overflow-y-auto px-2 pb-2">
                        {filter === 'all' && (
                            <div className="group/row relative [@media(hover:none)]:pe-8">
                                <button
                                    type="button"
                                    onClick={pick(onOpenGeneral)}
                                    className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-sm transition-colors', generalUnseen ? 'font-semibold' : 'font-medium', activeThreadId === null ? 'bg-muted/60' : 'hover:bg-muted/40')}
                                >
                                    <MessagesSquare className="size-3.5 text-brand-text" />
                                    {tThreads('general')}
                                    {generalUnseen && <StatusDot tone="brand" label={tList('notOpened')} />}
                                </button>
                                <div className="absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center [@media(hover:none)]:end-0">
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                aria-label={t('moreForGeneral')}
                                                variant="ghost"
                                                size="icon-sm"
                                                className="bg-background opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100"
                                            >
                                                <EllipsisIcon className="size-4" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-auto">
                                            <TooltipDisabledReason reason={clearLockedReason} side="left" className="flex w-full">
                                                <DropdownMenuItem variant="destructive" disabled={!!clearLockedReason} onSelect={() => setConfirmingClear(true)} className="w-full">
                                                    <Trash2Icon />
                                                    {t('clear')}
                                                </DropdownMenuItem>
                                            </TooltipDisabledReason>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>
                        )}
                        {days.map(({ day, entries: dayEntries }) => (
                            <div key={day} className="pb-1">
                                <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">{day}</p>
                                {dayEntries.map(entry => (
                                    <ChatListRow key={entry.engineSessionId} entry={entry} active={entry.id === activeThreadId} running={entry.status === 'working'} unseen={!!entry.id && unseenIds.has(entry.id)} adopting={false} onOpen={pick(() => entry.id && onOpenThread(entry.id))} rename={rename} actions={threadArchive.actionsFor(entry)} />
                                ))}
                            </div>
                        ))}
                        {filter === 'all' &&
                            older.olderLeft &&
                            (older.failed ? (
                                <Button variant="ghost" size="sm" className="mx-auto my-1 flex h-auto whitespace-normal text-center text-xs text-muted-foreground" onClick={older.retry}>
                                    {tList('loadOlderFailed')}
                                </Button>
                            ) : (
                                <div ref={holdSentinel} className="min-h-px">
                                    {older.loading && <ChatsSkeleton rows={2} />}
                                </div>
                            ))}
                        {days.length === 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground">{filter === 'needs' ? tList('emptyNeeds') : t('empty')}</p>}
                        {filter === 'all' && (
                            <ArchivedThreads count={threads.archivedCount}>
                                {threads.archived.map(entry => (
                                    <ChatListRow key={entry.engineSessionId} entry={entry} active={entry.id === activeThreadId} running={false} adopting={false} onOpen={pick(() => entry.id && onOpenThread(entry.id))} rename={rename} actions={threadArchive.actionsFor(entry)} />
                                ))}
                            </ArchivedThreads>
                        )}
                    </div>
                    {threadArchive.dialogs}
                    <ConfirmDialog
                        open={confirmingClear}
                        onOpenChange={next => !next && !clearing && setConfirmingClear(false)}
                        title={t('clearConfirm.title')}
                        description={t('clearConfirm.description', foremanName)}
                        confirmLabel={t('clearConfirm.confirm')}
                        pending={clearing}
                        onConfirm={event => {
                            event.preventDefault()
                            void clearGeneral()
                        }}
                    />
                </div>
            </PopoverContent>
        </Popover>
    )
}
