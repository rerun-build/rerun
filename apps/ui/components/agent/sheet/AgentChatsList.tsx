'use client'

import { SlackIcon, TeamsIcon, TelegramIcon } from '@rerun/ui/experts'
import { InboxRow } from '@rerun/ui/inbox'
import { groupByDay } from '@rerun/i18n/format'
import { ScrambleText } from '@rerun/ui/motion'
import { Badge, StatusDot } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { toast as notify } from 'sonner'

import { adoptEngineSessionAction } from '@/app/api/_actions/session.actions'
import { fileThreadAction } from '@/app/api/_actions/thread-folders.actions'
import { isScheduledSource, reportBestEffortFailure, type SessionHistoryEntry, type ThreadFolder } from '@rerun/contracts'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ReadError, ReadErrorLine } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { useAgentLiveSessions } from '@/hooks/useAgentLiveSessions'
import { useAttentionSessions } from '@/hooks/useAttentionSessions'
import { useCountedUnseenSessionIds } from '@/hooks/useUnseenGroups'
import { ArchiveIcon, CalendarClock, CheckCheckIcon, CircleIcon, CopyIcon, EllipsisIcon, InboxIcon, LoaderIcon, PencilIcon, Trash2Icon, WebhookIcon } from '@/lib/icons'
import { readFromHub } from '@/lib/reads/read-from-hub'
import { messageDayLabel, messageTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'

import { ChatRowRenameField, useCopySessionId, useMarkUnread, useSessionRename, type SessionRename } from './SessionRename'
import { useKeptPart } from './kept-threads'
import { ArchivedThreads, InboxThreadActions, InboxThreadMenu, useThreadArchive, type ThreadRowActions } from './ThreadArchive'
import { folderOfPlace } from './thread-folders'
import { DraggableThread, ThreadMoveMenu, useAfterMenuClose, type ThreadFoldersModel } from './ThreadFolders'
import { inPlace, requestOfPlace, type ThreadPlace } from './thread-groups'
import type { ThreadsLabels } from './ThreadsParts'
import { ThreadsRail } from './ThreadsRail'
import { CLEANUP_AGES, finishedOlderThan, RowCheck, SelectionBar, SelectionBarSlot, SelectionPeriods, useThreadSelection, type AgeCounts, type CleanupAge } from './ThreadsSelection'
import { useThreadFolders } from './useThreadFolders'
import { useThreadPages } from './useThreadPages'

// Where the list opens: on what waits for the person, or on the place that makes sense right now.
export type ChatsFilter = 'all' | 'needs'

const NO_ENTRIES: SessionHistoryEntry[] = []

const isAutomated = (entry: SessionHistoryEntry) => isScheduledSource(entry.source)

type AgentChatsListProps = {
    agentId: string
    agentName: string
    activeSessionId: string | null
    initialFilter: ChatsFilter
    onSelect: (sessionId: string, title: string) => void
    onRename: (sessionId: string, title: string) => Promise<boolean>
    // Archived or deleted: its tab closes.
    onThreadGone: (sessionId: string) => void
    onCreateNew: () => void
    onClose: () => void
    // The Chief of Staff's General, on top of its chats, and how its list is named.
    pinned?: ReactNode
    labels?: ThreadsLabels
}

/**
 * The coworker's threads, sorted into places: what waits on the person, the chats, what another
 * coworker opened, and one place per routine. Each place reads its own newest threads, then the
 * older ones as the list scrolls. A request is a thread like any other, only marked, and opening it
 * leads back into it. A coworker's General is not listed: it has its own tab, always there. The
 * Chief of Staff's has none, so it comes pinned on top of the chats.
 */
export function AgentChatsList({ agentId, agentName, activeSessionId, initialFilter, onSelect, onRename, onThreadGone, onCreateNew, onClose, pinned, labels }: AgentChatsListProps) {
    const t = useTranslations('agent.agentChatsList')
    const tErrors = useTranslations('errors')
    const [adopting, setAdopting] = useState<string | null>(null)
    const attention = useAttentionSessions(agentId)
    const markSessionsHandled = useBoardStore(s => s.markSessionsHandled)
    // What runs right now comes from the live statuses, not from the history.
    const sessions = useAgentLiveSessions(agentId)
    const unseenIds = useCountedUnseenSessionIds(agentId)

    const [place, setPlace] = useState<ThreadPlace>(initialFilter === 'needs' || attention.length > 0 ? 'needs' : 'chats')
    const [query, setQuery] = useState('')
    const scrollRef = useRef<HTMLDivElement | null>(null)
    const searched = query.trim()
    // Read again after threads the list never loaded were archived or deleted at once, or were filed.
    const [readCount, setReadCount] = useState(0)
    const folderBook = useThreadFolders(agentId, readCount)
    const [generation, setGeneration] = useState(0)
    const pages = useThreadPages(agentId, searched ? { filter: 'all', options: { query: searched } } : requestOfPlace(place), scrollRef, generation)
    const { sentinelRef } = pages

    const [places] = useKeptPart('places', agentId, readCount)
    // The archived ones fold at the bottom of Chats, read when the list opens.
    const [archivedPage, changeArchived] = useKeptPart('archived', agentId, readCount)
    const archivedEntries = archivedPage?.entries ?? NO_ENTRIES
    const threadGone = (sessionId: string) => {
        pages.forget(sessionId)
        onThreadGone(sessionId)
    }

    const runningIds = useMemo(() => new Set(sessions.filter(s => s.status === 'working').map(s => s.id)), [sessions])
    const adopt = (entry: SessionHistoryEntry) => adoptEngineSessionAction(agentId, entry.engineSessionId, entry.title)
    const threads = useThreadArchive({ live: pages.entries ?? NO_ENTRIES, archived: archivedEntries, archivedTotal: archivedPage?.total ?? 0, resolveId: adopt, onGone: threadGone, onSettled: () => setReadCount(count => count + 1) })
    const searchedIds = useMemo(() => new Set((pages.entries ?? []).map(entry => entry.engineSessionId)), [pages.entries])
    // A thread restored from Archived goes back to its own place, and a search keeps what it found. One
    // waiting on the person stays in its place too: Needs you is a shortcut to it, not where it lives.
    const listed = pages.entries && threads.live.filter(entry => entry.kind !== 'general' && (searched ? searchedIds.has(entry.engineSessionId) : inPlace(entry, place)))
    const inboxItems = attention.filter(item => !threads.isGone(item.engineSessionId ?? item.id)).map(item => ({ ...item, agentName }))
    // A thread waiting on the person, a failed one first among them, is archived like any other.
    const inboxActions = (sessionId: string) => {
        const item = attention.find(candidate => candidate.id === sessionId)
        if (!item) return null
        const known = pages.entries?.find(entry => entry.id === sessionId)
        const entry: SessionHistoryEntry = known ?? { id: item.id, agentId, engineSessionId: item.engineSessionId ?? item.id, title: item.title, status: item.status, updatedAt: item.updatedAt ?? new Date().toISOString(), source: 'dashboard', originAgentId: null, originAgentName: null, automationName: null, outcome: null, kind: 'thread', createdAt: item.updatedAt ?? new Date().toISOString(), firstMessage: null, archivedAt: null }
        return threads.actionsFor(entry)
    }
    const selection = useThreadSelection()
    const finished = useFinishedThreads(agentId, searched ? null : place, selection.selecting)
    const finishedNow = (finished ?? []).filter(entry => !threads.isGone(entry.engineSessionId))
    const ageCounts = Object.fromEntries(CLEANUP_AGES.map(days => [days, finishedOlderThan(finishedNow, days, runningIds).length])) as AgeCounts
    const order = (listed ?? []).map(entry => entry.engineSessionId)
    const known = new Map([...finishedNow, ...(listed ?? [])].map(entry => [entry.engineSessionId, entry]))
    const selectedEntries = () => [...selection.selected].flatMap(key => known.get(key) ?? [])
    const tick = (entry: SessionHistoryEntry, range: boolean) => {
        if (!selection.selecting) threads.dismissToast()
        selection.toggle(entry.engineSessionId, { range, order })
    }
    const pickOlderThan = (days: CleanupAge) =>
        selection.pick(
            finishedOlderThan(finishedNow, days, runningIds).map(entry => entry.engineSessionId),
            days
        )
    const toggleAll = () => (order.length > 0 && order.every(key => selection.selected.has(key)) ? selection.clear() : selection.pick(order))
    const settleSelected = (act: (entries: SessionHistoryEntry[]) => Promise<void>) => {
        const entries = selectedEntries()
        selection.clear()
        return act(entries)
    }
    const choosePlace = (next: ThreadPlace) => {
        selection.clear()
        setPlace(next)
    }
    const search = (next: string) => {
        selection.clear()
        setQuery(next)
    }

    // The server's count, unless the place shown is all loaded: then what the list holds, archives made here included.
    const countOf = (of: ThreadPlace, counted: number | undefined) => (!searched && place === of && pages.complete && listed ? listed.length : (counted ?? null))

    const open = async (entry: SessionHistoryEntry) => {
        if (entry.id) {
            onSelect(entry.id, entry.title)
            return
        }
        // A conversation another coworker started lives on the engine only until someone opens it.
        setAdopting(entry.engineSessionId)
        try {
            onSelect(await adoptEngineSessionAction(agentId, entry.engineSessionId, entry.title), entry.title)
        } catch {
            notify.error(tErrors('generic'))
        } finally {
            setAdopting(null)
        }
    }

    // The history is not read again while the list is open: the new title is written into it.
    const rename = useSessionRename(async (engineSessionId, title) => {
        const entry = [...(pages.entries ?? []), ...archivedEntries].find(candidate => candidate.engineSessionId === engineSessionId)
        if (!entry) return false
        // Like opening it: a conversation that lives on the engine only gets its row first.
        const sessionId = entry.id ?? (await adoptEngineSessionAction(agentId, engineSessionId, entry.title))
        if (!(await onRename(sessionId, title))) return false
        const renamed = (candidate: SessionHistoryEntry) => (candidate.engineSessionId === engineSessionId ? { ...candidate, id: sessionId, title } : candidate)
        pages.update(entries => entries.map(renamed))
        changeArchived(page => ({ ...page, entries: page.entries.map(renamed) }))
        return true
    })

    // A thread to file in the folder about to be named, from its ⋯ menu.
    const [filingInNew, setFilingInNew] = useState<SessionHistoryEntry | null>(null)
    // A search reads without asking where its threads are filed: the folders say it then.
    const folderOfEntry = (entry: SessionHistoryEntry) => entry.folderId ?? (entry.id ? folderBook.folderOf.get(entry.id) : undefined) ?? null
    const fileEntry = async (entry: SessionHistoryEntry, folderId: string | null) => {
        const from = folderOfEntry(entry)
        if (from === folderId) return
        // Like renaming it: a conversation that lives on the engine only gets its row first.
        const sessionId = entry.id ?? (await adoptEngineSessionAction(agentId, entry.engineSessionId, entry.title).catch(() => null))
        if (!sessionId) {
            notify.error(tErrors('generic'))
            return
        }
        const filedIn = (to: string | null) => (candidate: SessionHistoryEntry) => (candidate.engineSessionId === entry.engineSessionId ? { ...candidate, id: sessionId, folderId: to } : candidate)
        pages.update(entries => entries.map(filedIn(folderId)))
        folderBook.moved(sessionId, folderId)
        const result = await fileThreadAction(agentId, sessionId, folderId)
        if (!result.ok) {
            pages.update(entries => entries.map(filedIn(from)))
            folderBook.moved(sessionId, from)
            notify.error(result.error)
            return
        }
        setReadCount(count => count + 1)
    }
    const createFolder = async (parentId: string | null, name: string) => {
        const waiting = parentId === null ? filingInNew : null
        const folder = await folderBook.create(parentId, name)
        if (folder && waiting) await fileEntry(waiting, folder.id)
    }
    const deleteFolder = async (id: string) => {
        const shown = folderOfPlace(place)
        if (shown && (shown === id || folderBook.folders.some(folder => folder.id === shown && folder.parentId === id))) choosePlace('chats')
        if (!(await folderBook.remove(id))) return
        // Its threads go back to their places: the one shown reads them again.
        setGeneration(count => count + 1)
        setReadCount(count => count + 1)
    }
    const moveOf = (entry: SessionHistoryEntry): RowMove => ({ folders: folderBook.folders, currentId: folderOfEntry(entry), onMove: folderId => void fileEntry(entry, folderId), onCreate: () => setFilingInNew(entry) })

    const rowOf = (entry: SessionHistoryEntry) => {
        const row = <ChatListRow key={entry.engineSessionId} entry={entry} active={!!entry.id && entry.id === activeSessionId} running={!!entry.id && runningIds.has(entry.id)} unseen={!!entry.id && unseenIds.has(entry.id)} adopting={adopting === entry.engineSessionId} onOpen={() => void open(entry)} rename={rename} actions={threads.actionsFor(entry)} selection={{ selecting: selection.selecting, selected: selection.selected.has(entry.engineSessionId), onToggle: range => tick(entry, range) }} move={folderBook.available ? moveOf(entry) : undefined} />
        if (!folderBook.available) return row
        // A row being renamed is a field: a drag would take its text selection.
        return (
            <DraggableThread key={entry.engineSessionId} id={entry.engineSessionId} title={entry.title} disabled={rename.rename?.id === entry.engineSessionId}>
                {row}
            </DraggableThread>
        )
    }
    const byDay = (entries: SessionHistoryEntry[]) => <ThreadDays entries={entries} rowOf={rowOf} />

    const loadMore = pages.error ? (
        <ReadErrorLine onRetry={pages.retry} className="justify-center py-1" />
    ) : (
        pages.hasOlder &&
        (pages.olderFailed ? (
            <Button variant="ghost" size="sm" className="mx-auto my-1 flex h-auto whitespace-normal text-center text-xs text-muted-foreground" onClick={pages.retryOlder}>
                {t('loadOlderFailed')}
            </Button>
        ) : (
            <div ref={sentinelRef} className="min-h-px">
                {pages.loadingOlder && <ChatsSkeleton rows={2} />}
            </div>
        ))
    )

    const unread = pages.error ? <ReadError error={pages.error} onRetry={pages.retry} className="mt-2" /> : <ChatsSkeleton />

    const folders: ThreadFoldersModel | undefined = folderBook.available
        ? {
              folders: folderBook.folders,
              rowsOf: () => (listed === null ? unread : listed.length > 0 ? [<Fragment key="rows">{byDay(listed)}</Fragment>, <Fragment key="more">{loadMore}</Fragment>] : null),
              onCreate: (parentId, name) => void createFolder(parentId, name),
              onRename: (id, name) => void folderBook.rename(id, name),
              onDelete: id => void deleteFolder(id),
              onMove: (threadId, folderId) => {
                  const entry = pages.entries?.find(candidate => candidate.engineSessionId === threadId)
                  if (entry) void fileEntry(entry, folderId)
              },
              draftAtTop: !!filingInNew,
              onDraftDone: () => setFilingInNew(null),
          }
        : undefined

    return (
        <div className="relative flex min-h-0 flex-col">
            <ThreadsRail
                place={place}
                onPlaceChange={choosePlace}
                needs={inboxItems.map(item => (
                    <InboxThreadActions key={item.id} value={inboxActions}>
                        <InboxRow item={item} onOpen={() => onSelect(item.id, item.title)} onMarkRead={() => markSessionsHandled([item.id])} Menu={InboxThreadMenu} />
                    </InboxThreadActions>
                ))}
                needsCount={inboxItems.length}
                markAllRead={
                    <ConfirmDialog title={t('markAllRead.title')} description={t('markAllRead.description', { count: attention.length })} confirmLabel={t('markAllRead.confirm')} confirmVariant="default" onConfirm={() => markSessionsHandled(attention.map(item => item.id))}>
                        <Button size="xs" variant="ghost" className="h-6 text-muted-foreground">
                            <CheckCheckIcon className="size-3.5" />
                            {t('markAllRead.confirm')}
                        </Button>
                    </ConfirmDialog>
                }
                chatsCount={countOf('chats', places?.chats)}
                fromCoworkersCount={countOf('coworkers', places?.fromCoworkers)}
                routines={places?.routines ?? []}
                listed={listed}
                archived={
                    <ArchivedThreads count={threads.archivedCount}>
                        {threads.archived.map(entry => (
                            <ChatListRow key={entry.engineSessionId} entry={entry} active={false} running={false} adopting={false} onOpen={() => void open(entry)} rename={rename} actions={threads.actionsFor(entry)} />
                        ))}
                    </ArchivedThreads>
                }
                byDay={byDay}
                unread={unread}
                loadMore={loadMore}
                query={query}
                onQueryChange={search}
                scrollRef={scrollRef}
                onCreateNew={onCreateNew}
                onClose={onClose}
                pinned={pinned}
                labels={labels}
                folders={folders}
                listTop={<SelectionPeriods show={selection.selecting} count={selection.selected.size} total={order.length} counts={ageCounts} age={selection.age} onAge={pickOlderThan} onToggleAll={toggleAll} />}
            />
            {threads.dialogs}
            <SelectionBarSlot show={selection.selecting}>
                <SelectionBar count={selection.selected.size} onArchive={() => void settleSelected(threads.archiveMany)} onDelete={() => void settleSelected(threads.deleteMany)} onClear={selection.clear} deleteLockedReason={threads.deleteLockedReason} />
            </SelectionBarSlot>
        </div>
    )
}

// The finished threads of the place shown, however far back, read once threads are ticked: what the periods count and tick.
function useFinishedThreads(agentId: string, place: ThreadPlace | null, selecting: boolean) {
    const request = place ? requestOfPlace(place) : null
    const key = request && selecting ? JSON.stringify([agentId, request]) : null
    const [read, setRead] = useState<{ key: string; entries: SessionHistoryEntry[] } | null>(null)
    useEffect(() => {
        if (!key) return
        let alive = true
        const [, { filter, options }] = JSON.parse(key) as [string, NonNullable<ReturnType<typeof requestOfPlace>>]
        readFromHub('finishedThreads', agentId, { filter, options, days: CLEANUP_AGES[0] })
            .then(entries => alive && setRead({ key, entries }))
            .catch(error => {
                reportBestEffortFailure(error, 'thread cleanup periods')
                if (alive) setRead({ key, entries: [] })
            })
        return () => {
            alive = false
        }
    }, [agentId, key])
    return read && read.key === key ? read.entries : null
}

function ThreadDays({ entries, rowOf }: { entries: SessionHistoryEntry[]; rowOf: (entry: SessionHistoryEntry) => ReactNode }) {
    const locale = useLocale()
    return groupByDay(entries, iso => messageDayLabel(iso, locale)).map(({ day, entries: ofDay }) => (
        <div key={day} className="pb-1">
            <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">{day}</p>
            {ofDay.map(rowOf)}
        </div>
    ))
}

// Where the conversation is filed, and the folders it can go to.
export type RowMove = { folders: ThreadFolder[]; currentId: string | null; onMove: (folderId: string | null) => void; onCreate: () => void }

// `selecting`: some thread of the list is ticked.
type RowSelection = { selecting: boolean; selected: boolean; onToggle: (range: boolean) => void }

// `unseen`: the reader has not opened it since a run finished, or marked it unread: one of those its coworker's
// number counts.
type ChatRowProps = { entry: SessionHistoryEntry; active: boolean; running: boolean; unseen?: boolean; adopting: boolean; onOpen: () => void }
// `inset`: the row sits in a surface that already draws its hover and its state, after a box.
// `shownTitle`: the title last seen, kept while the row is a field.
type ChatRowLook = { inset?: boolean; shownTitle: RefObject<string | null> }

/**
 * A row of the list with what can be done to it. The row is one button from edge to edge, so its
 * buttons sit beside it, over the time, rather than inside it: Archive in one click, and the menu.
 * Renaming turns the row into a field. An archived row offers Restore and Delete only.
 */
export function ChatListRow({ rename, actions, selection, move, ...row }: ChatRowProps & { rename: SessionRename; actions?: ThreadRowActions; selection?: RowSelection; move?: RowMove }) {
    const t = useTranslations('agent.agentChatsList')
    const tRename = useTranslations('agent.sessionRename')
    const copySessionId = useCopySessionId()
    const markUnread = useMarkUnread()
    const { entry, running, unseen } = row
    const archived = !!entry.archivedAt
    const renaming = rename.rename?.id === entry.engineSessionId ? rename.rename : null
    const afterClose = useAfterMenuClose()
    const shownTitle = useRef<string | null>(null)
    if (renaming) {
        return <ChatRowRenameField title={entry.title} status={renaming.status} focus={renaming.focus} onSubmit={title => void rename.submit(entry.engineSessionId, title)} onCancel={rename.cancel} />
    }
    const archiveLabel = running ? t('stopAndArchive') : t('archive')
    // Once a thread is ticked, a click on a row ticks it instead of opening it, and its buttons step aside.
    const body = selection?.selecting ? (
        <div
            onClickCapture={event => {
                event.preventDefault()
                event.stopPropagation()
                selection.onToggle(event.shiftKey)
            }}
        >
            <ChatRow {...row} inset shownTitle={shownTitle} />
        </div>
    ) : (
        <div className={cn('group/row relative', archived || !actions ? '[@media(hover:none)]:pe-8' : '[@media(hover:none)]:pe-16 [&:has(:focus-visible)>button>span:last-child]:invisible [&:hover>button>span:last-child]:invisible')}>
            <ChatRow {...row} inset={!!selection} shownTitle={shownTitle} />
            <div className="absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center [@media(hover:none)]:end-0">
                {actions && !archived && (
                    <TooltipLabeled label={archiveLabel} side="top">
                        <Button aria-label={t('archiveFor', { title: entry.title })} variant="ghost" size="icon-sm" onClick={actions.onArchive} className="bg-background opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100">
                            <ArchiveIcon className="size-4" />
                        </Button>
                    </TooltipLabeled>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button aria-label={t('moreFor', { title: entry.title })} variant="ghost" size="icon-sm" className="bg-background opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100">
                            <EllipsisIcon className="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        className="w-auto"
                        onCloseAutoFocus={afterClose.onCloseAutoFocus}
                    >
                        {actions && archived ? (
                            <DropdownMenuItem onSelect={actions.onRestore}>
                                <InboxIcon />
                                {t('restore')}
                            </DropdownMenuItem>
                        ) : (
                            <>
                                <DropdownMenuItem onSelect={() => rename.start(entry.engineSessionId)}>
                                    <PencilIcon />
                                    {tRename('rename')}
                                </DropdownMenuItem>
                                {move && (
                                    <ThreadMoveMenu
                                        folders={move.folders}
                                        currentId={move.currentId}
                                        onMove={move.onMove}
                                        onCreate={afterClose.later(move.onCreate)}
                                    />
                                )}
                                {actions && (
                                    <DropdownMenuItem onSelect={actions.onArchive}>
                                        <ArchiveIcon />
                                        {archiveLabel}
                                    </DropdownMenuItem>
                                )}
                            </>
                        )}
                        <DropdownMenuItem onSelect={() => void copySessionId(entry.id ?? entry.engineSessionId)}>
                            <CopyIcon />
                            {tRename('copySessionId')}
                        </DropdownMenuItem>
                        {!archived && (
                            <DropdownMenuItem disabled={!entry.id || unseen} onSelect={() => entry.id && void markUnread(entry.id)}>
                                <CircleIcon />
                                {tRename('markUnread')}
                            </DropdownMenuItem>
                        )}
                        {actions && (
                            <>
                                <DropdownMenuSeparator />
                                <TooltipDisabledReason reason={actions.deleteLockedReason} side="left" className="flex w-full">
                                    <DropdownMenuItem variant="destructive" disabled={!!actions.deleteLockedReason} onSelect={actions.onDelete} className="w-full">
                                        <Trash2Icon />
                                        {t('delete')}
                                    </DropdownMenuItem>
                                </TooltipDisabledReason>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    )
    if (!selection) return body
    // The box sits inside the row's surface, which carries the hover, the open thread and the tick.
    return (
        <div className={cn('flex items-center gap-1 rounded-lg ps-2.5 transition-colors', selection.selected || row.active ? 'bg-muted/60' : 'hover:bg-muted/40')}>
            <RowCheck checked={selection.selected} title={entry.title} onToggle={selection.onToggle} />
            <div className="min-w-0 flex-1">{body}</div>
        </div>
    )
}

function ChatRow({ entry, active, running, unseen = false, adopting, onOpen, inset = false, shownTitle }: ChatRowProps & ChatRowLook) {
    const t = useTranslations('agent.agentChatsList')
    const locale = useLocale()
    const SourceIcon = entry.source === 'trigger' ? WebhookIcon : CalendarClock
    // A run titled before the hub retitled them, or by an engine that sends no final answer, is still
    // named after its routine: the routine line would only repeat it.
    const routine = isAutomated(entry) && entry.automationName && entry.automationName !== entry.title ? entry.automationName : null
    return (
        <button type="button" disabled={adopting} onClick={onOpen} className={cn('flex w-full items-center gap-2.5 rounded-lg py-2 text-start transition-colors disabled:opacity-50', inset ? 'pe-2.5 ps-1.5' : cn('px-2.5', active ? 'bg-muted/60' : 'hover:bg-muted/40'))}>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                    {isAutomated(entry) && !routine && <SourceIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
                    {entry.fromSlack && <SlackIcon label={t('fromSlack')} className="size-3.5 shrink-0 text-muted-foreground" />}
                    {entry.fromTeams && <TeamsIcon label={t('fromTeams')} className="size-3.5 shrink-0 text-muted-foreground" />}
                    {entry.fromTelegram && <TelegramIcon label={t('fromTelegram')} className="size-3.5 shrink-0 text-muted-foreground" />}
                    <ScrambleText text={entry.title} shown={shownTitle} className={cn('truncate text-sm', unseen ? 'font-semibold' : 'font-medium', entry.outcome === 'failed' && 'text-destructive', entry.outcome === 'nothing' && 'text-muted-foreground')} />
                    {running && (
                        <Badge size="xs" tone="green" glow={false}>
                            {t('running')}
                        </Badge>
                    )}
                </span>
                {routine && (
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                        <SourceIcon aria-hidden className="size-3 shrink-0" />
                        <span className="truncate">{routine}</span>
                    </span>
                )}
                {entry.originAgentName && <span className="truncate text-xs text-muted-foreground">{t('startedBy', { name: entry.originAgentName })}</span>}
            </span>
            {adopting ? (
                <LoaderIcon className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
            ) : (
                <span className={cn('flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums', unseen ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                    {unseen && <StatusDot tone="brand" label={t('notOpened')} />}
                    {messageTime(entry.updatedAt, locale)}
                </span>
            )}
        </button>
    )
}

const SKELETON_WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-3/5']

function ChatsSkeleton({ rows = SKELETON_WIDTHS.length }: { rows?: number }) {
    return (
        <>
            {SKELETON_WIDTHS.slice(0, rows).map((width, i) => (
                <div key={i} className="flex items-center gap-2.5 px-2.5 py-2.5">
                    <Skeleton className={cn('h-3.5', width)} />
                    <Skeleton className="ms-auto h-3 w-6 shrink-0" />
                </div>
            ))}
        </>
    )
}
