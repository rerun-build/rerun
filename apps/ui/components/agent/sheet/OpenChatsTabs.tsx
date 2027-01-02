'use client'

import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { formatContact } from '@rerun/i18n/format'
import { BorderBeam } from '@rerun/ui'
import { MOTION, ScrambleText, TRANSITION } from '@rerun/ui/motion'
import { StatusDot, useScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { createContext, use, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CoworkerStateChip } from '@/components/workspace-view/CoworkerStateChip'
import { isGeneralTab, type SessionTab } from '@/hooks/useSessionTabs'
import { ATTENTION_STATUSES } from '@/lib/board/attention'
import type { SessionStatus } from '@/lib/board/types'
import { alongTheAxis } from '@/lib/dnd'
import { ArchiveIcon, CircleIcon, CopyIcon, MessagesSquare, PencilIcon, PlusIcon, RefreshCcwIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'

import { DeleteConversationItem } from './DeleteConversationItem'
import { TabRenameField, useCopySessionId, useMarkUnread, type SessionRename, type SessionRenameState } from './SessionRename'

export type TabState = 'live' | 'needs' | 'quiet'

// `chip`: the active tab on a muted fill. `browser`: the row sits on the shell's frame and the active tab
// is the top of the surface under it, as a browser draws it.
type TabsLook = 'chip' | 'browser'

// The row's look, and the one fill every tab of the row shares (`layoutId`): it glides to the tab picked.
const RowContext = createContext<{ look: TabsLook; fillId: string }>({ look: 'chip', fillId: '' })

// A new tab takes its room as it comes and fades in, cut by the room's sides widened by the feet of the
// active tab (13 px), so they always show: `clippedWhileMoving` lets them out only once its animations
// resolve, and a widening cut short by the next render never does, leaving them cut for good.
const TAB_ROOM = MOTION.widen

function tabStateOf(status: SessionStatus | undefined): TabState {
    if (status === 'working') return 'live'
    if (status && ATTENTION_STATUSES.has(status)) return 'needs'
    return 'quiet'
}

type OpenChatsTabsProps = {
    tabs: SessionTab[]
    activeIndex: number
    onSelect: (index: number) => void
    onClose: (index: number) => void
    // Every other thread closes but the ones still working.
    onCloseOthers?: (index: number) => void
    // Sets the conversation aside, where closing its tab only hides it.
    onArchive?: (index: number) => void
    // Erases the conversation for good, once confirmed. Undefined on a tab that holds none yet.
    deleteOf?: (tab: SessionTab) => (() => void) | undefined
    // Delete shows disabled, with why.
    deleteLockedReason?: string
    onCreate: () => void
    // Without it the threads keep their places: none is dragged.
    onMove?: (from: number, to: number) => void
    // Without it the tabs are read-only: no rename by double-click, no menu on right-click.
    rename?: SessionRename
    // Conversations that are not the board's sessions (the Chief of Staff's threads) say their own status.
    statusOf?: (tab: SessionTab) => SessionStatus | undefined
    // The conversations its coworker's number counts: the tab of each one carries a dot.
    unseenIds?: ReadonlySet<string>
    // Starts General over, from its right-click menu.
    onResetGeneral?: () => void
    // Moves on when the titles are read again rather than changed: none of them scrambles then.
    titlesRead?: string | number
    look?: TabsLook
}

/**
 * The coworker's open conversations, left-aligned under the pills: General pinned first, out of the
 * row that scrolls, then the open threads, the active one on a fill that glides from tab to tab, the
 * others as plain text; a new thread takes its room as it comes. Too many to fit, the row scrolls and
 * only the edge still hiding a tab fades. A thread is renamed where its title stands: the tab turns
 * into a field, and a save that failed says so under the row.
 * A thread is dragged left or right to another place, never before General.
 */
export function OpenChatsTabs({ tabs, activeIndex, onSelect, onClose, onCloseOthers, onArchive, deleteOf, deleteLockedReason, onCreate, onMove, rename, statusOf, unseenIds, onResetGeneral, titlesRead, look = 'chip' }: OpenChatsTabsProps) {
    const t = useTranslations('agent.openChatsTabs')
    const tRename = useTranslations('agent.sessionRename')
    const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
    const fadeMask = useScrollFade(scroller, { axis: 'x' })
    const sessions = useBoardStore(s => s.sessions)
    const statusById = useMemo(() => new Map(sessions.map(session => [session.id, session.status])), [sessions])
    const fillId = useId()
    const row = useMemo(() => ({ look, fillId }), [look, fillId])
    const browser = look === 'browser'
    const copySessionId = useCopySessionId()
    const markUnread = useMarkUnread()
    const isUnseen = (tab: SessionTab) => !!tab.id && !!unseenIds?.has(tab.id)
    // Undefined on a tab nobody has spoken in yet, and on one already unread.
    const markUnreadOf = (tab: SessionTab) => (tab.id && !isUnseen(tab) ? () => void markUnread(tab.id!) : undefined)

    useEffect(() => {
        if (!scroller) return
        const active = scroller.querySelector<HTMLElement>('[data-active="true"]')
        if (!active) return
        const showActive = (behavior: ScrollBehavior) => active.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior })
        showActive('smooth')
        // Followed again while it is not whole on screen: a new tab still taking its room, or a chat kept
        // mounted while hidden (another coworker on screen, the panel closed), whose row had no width.
        const observer = new ResizeObserver(() => {
            const row = scroller.getBoundingClientRect()
            const tab = active.getBoundingClientRect()
            // The scroll padding keeps room for the feet of the browser look's tab.
            const room = Number.parseFloat(getComputedStyle(scroller).scrollPaddingInlineStart) || 0
            if (row.width > 0 && (tab.left < row.left + room || tab.right > row.right - room)) showActive('instant')
        })
        observer.observe(scroller)
        // The tabs' own row, which grows with the room a new tab takes; the tab itself keeps its size.
        if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
        return () => observer.disconnect()
    }, [scroller, activeIndex])

    const general = isGeneralTab(tabs[0]) ? tabs[0] : null
    const offset = general ? 1 : 0
    const threads = tabs.slice(offset)

    const stateOf = (tab: SessionTab): TabState => tabStateOf(statusOf ? statusOf(tab) : tab.id ? statusById.get(tab.id) : undefined)

    const renaming = rename?.rename
    const renameFailed = renaming?.status === 'error' && threads.some(tab => tab.id === renaming.id)

    return (
        <RowContext value={row}>
            <div className="flex flex-col gap-1">
                <div className={cn('flex w-full gap-1', browser ? 'items-end px-2 md:px-3' : 'items-center px-3')}>
                    {general && (
                        <>
                            <MainChatTab active={activeIndex === 0} unseen={isUnseen(general)} onSelect={() => onSelect(0)} hasMenu={!!rename && !!general.id} onMarkUnread={markUnreadOf(general)} onReset={general.id ? onResetGeneral : undefined} />
                            {!browser && <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border" />}
                        </>
                    )}
                    <div ref={setScroller} className={cn('min-w-0 overflow-x-auto [scrollbar-width:none]', browser && '-ms-3.5 scroll-px-3.5 ps-3.5 pe-3.5')} style={{ maskImage: fadeMask, WebkitMaskImage: fadeMask }}>
                        <SortableThreads uids={threads.map(tab => tab.uid)} onMove={onMove && ((from, to) => onMove(from + offset, to + offset))}>
                            <AnimatePresence initial={false}>
                                {threads.map((tab, i) => {
                                    const index = i + offset
                                    const sessionId = tab.id
                                    const renamed = sessionId && renaming?.id === sessionId ? renaming : null
                                    return (
                                        <SortableThread key={tab.uid} uid={tab.uid} sortable={!!onMove} disabled={!!renamed}>
                                            <motion.div {...TAB_ROOM} className="shrink-0 [clip-path:inset(-1rem_-13px)]">
                                                <motion.div {...MOTION.fade}>
                                                    <ThreadTab
                                                        tab={tab}
                                                        active={index === activeIndex}
                                                        state={stateOf(tab)}
                                                        unseen={isUnseen(tab)}
                                                        onSelect={() => onSelect(index)}
                                                        onClose={() => onClose(index)}
                                                        onCloseOthers={onCloseOthers && threads.length > 1 ? () => onCloseOthers(index) : undefined}
                                                        onArchive={onArchive && sessionId ? () => onArchive(index) : undefined}
                                                        onDelete={deleteOf?.(tab)}
                                                        deleteLockedReason={deleteLockedReason}
                                                        onCopyId={sessionId ? () => void copySessionId(sessionId) : undefined}
                                                        onMarkUnread={markUnreadOf(tab)}
                                                        rename={rename}
                                                        renaming={renamed}
                                                        titlesRead={titlesRead}
                                                    />
                                                </motion.div>
                                            </motion.div>
                                        </SortableThread>
                                    )
                                })}
                            </AnimatePresence>
                        </SortableThreads>
                    </div>
                    <button
                        type="button"
                        aria-label={t('newThread')}
                        onClick={onCreate}
                        className={cn('flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:bg-muted/50 hover:text-foreground', browser && 'mb-1')}
                    >
                        <PlusIcon className="size-3.5" />
                    </button>
                </div>
                {renameFailed && (
                    <p role="alert" className="px-4 text-[11px] text-destructive">
                        {tRename('failed')}
                    </p>
                )}
            </div>
        </RowContext>
    )
}

const alongTheRow = alongTheAxis('x')

// A click, a double-click and the close button still answer: the mouse drags once it has moved a few
// pixels, a finger once it has held the tab a moment, so a swipe still scrolls the row.
function SortableThreads({ uids, onMove, children }: { uids: string[]; onMove?: (from: number, to: number) => void; children: ReactNode }) {
    const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }))
    // The same id on the server and in the browser: dnd-kit counts its own otherwise, and they differ.
    const id = useId()
    const { look } = use(RowContext)
    const row = <div className={cn('flex w-max gap-1', look === 'browser' ? 'items-end' : 'items-center')}>{children}</div>
    if (!onMove) return row
    const end = ({ active, over }: DragEndEvent) => {
        if (over && active.id !== over.id) onMove(uids.indexOf(String(active.id)), uids.indexOf(String(over.id)))
    }
    return (
        <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} modifiers={[alongTheRow]} onDragEnd={end}>
            <SortableContext items={uids} strategy={horizontalListSortingStrategy}>
                {row}
            </SortableContext>
        </DndContext>
    )
}

// The row's direct child: `alongTheRow` holds a drag inside the parent of the node dnd-kit moves, and
// what cuts a tab (its room) has to move along with it.
function SortableThread({ uid, sortable, disabled, children }: { uid: string; sortable: boolean; disabled: boolean; children: ReactNode }) {
    if (!sortable) return children
    return (
        <DraggableThread uid={uid} disabled={disabled}>
            {children}
        </DraggableThread>
    )
}

// The click that ends a drag opens nothing: the tab under the pointer is no longer the one pressed.
// Held, it is opaque: only the active tab has a solid fill, and the titles it passes over read through the others.
// Its bottom corners are round in the browser look too, so the foot of the active tab beside it still shows.
function DraggableThread({ uid, disabled, children }: { uid: string; disabled: boolean; children: ReactNode }) {
    const browser = use(RowContext).look === 'browser'
    const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: uid, disabled })
    const dragged = useRef(false)
    useEffect(() => {
        if (isDragging) dragged.current = true
    }, [isDragging])
    const swallowClick = (event: MouseEvent) => {
        if (!dragged.current) return
        dragged.current = false
        event.preventDefault()
        event.stopPropagation()
    }
    return (
        <div
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            {...listeners}
            onMouseDownCapture={() => (dragged.current = false)}
            onClickCapture={swallowClick}
            className={cn('relative shrink-0', isDragging && cn("z-10 cursor-grabbing before:absolute before:inset-x-0 before:top-0 before:bg-background before:content-[''] [&_*]:cursor-grabbing", browser ? 'before:bottom-px before:rounded-xl' : 'before:bottom-0 before:rounded-md'))}
        >
            {children}
        </div>
    )
}

type ThreadTabProps = {
    tab: SessionTab
    active: boolean
    state: TabState
    unseen: boolean
    onSelect: () => void
    onClose: () => void
    // Undefined when no other thread is open.
    onCloseOthers?: () => void
    onArchive?: () => void
    onDelete?: () => void
    deleteLockedReason?: string
    // Undefined on a tab nobody has spoken in yet: there is no conversation to point at, nor to rename.
    onCopyId?: () => void
    onMarkUnread?: () => void
    rename?: SessionRename
    // Set while this tab is the one being renamed: it turns into the field.
    renaming: SessionRenameState | null
    titlesRead?: string | number
}

function ThreadTab({ tab, active, state, unseen, onSelect, onClose, onCloseOthers, onArchive, onDelete, deleteLockedReason, onCopyId, onMarkUnread, rename, renaming, titlesRead }: ThreadTabProps) {
    const t = useTranslations('agent.openChatsTabs')
    const tRename = useTranslations('agent.sessionRename')
    const tList = useTranslations('agent.agentChatsList')
    const locale = useLocale()
    const browser = use(RowContext).look === 'browser'
    const shownTitle = useRef<string | null>(null)
    const { id: sessionId, title } = tab
    if (rename && renaming && sessionId) {
        return <TabRenameField title={title} status={renaming.status} focus={renaming.focus} onSubmit={next => void rename.submit(sessionId, next)} onCancel={rename.cancel} />
    }
    const onRename = rename && sessionId ? () => rename.start(sessionId) : undefined
    // The title's button is not `relative`: its `after` layer then covers the whole tab and half the gap on
    // each side, so a click anywhere on the tab opens it.
    const chip = (
        <div
            data-active={active}
            className={cn(
                'group relative flex shrink-0 items-center gap-1 text-xs transition-colors duration-(--motion-fast) ease-standard',
                browser ? 'h-9 rounded-t-xl ps-3.5 pe-1.5' : 'h-7 rounded-md ps-2.5 pe-1',
                active ? cn('text-foreground', browser && 'font-medium') : cn('text-muted-foreground hover:text-foreground', browser ? 'hover:bg-(--shell-tab-ghost)' : 'hover:bg-muted/50')
            )}
        >
            {active && <ActiveFill />}
            <button type="button" onClick={onSelect} onDoubleClick={onRename} className="flex min-w-0 items-center gap-1.5 after:absolute after:-inset-x-0.5 after:inset-y-0 after:content-['']">
                <TabStateMark state={state} />
                <ScrambleText text={formatContact(title, locale)} shown={shownTitle} readKey={titlesRead} className="max-w-[160px] truncate" />
                <UnseenDot unseen={unseen} />
            </button>
            <button
                type="button"
                aria-label={t('closeTab', { title })}
                onClick={onClose}
                className={cn('relative z-10 flex size-5 shrink-0 items-center justify-center rounded hover:bg-background/60', !active && 'opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100')}
            >
                <XIcon className="size-3" />
            </button>
        </div>
    )
    if (!rename) return chip
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>{chip}</ContextMenuTrigger>
            <ContextMenuContent>
                <ContextMenuItem disabled={!onRename} onSelect={onRename}>
                    <PencilIcon className="size-4" />
                    {tRename('rename')}
                </ContextMenuItem>
                <ContextMenuItem disabled={!onCopyId} onSelect={onCopyId}>
                    <CopyIcon className="size-4" />
                    {tRename('copySessionId')}
                </ContextMenuItem>
                <MarkUnreadItem onSelect={onMarkUnread} />
                {onArchive && (
                    <ContextMenuItem onSelect={onArchive}>
                        <ArchiveIcon className="size-4" />
                        {state === 'live' ? tList('stopAndArchive') : tList('archive')}
                    </ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={onClose}>
                    <XIcon className="size-4" />
                    {t('closeTabMenu')}
                </ContextMenuItem>
                <ContextMenuItem disabled={!onCloseOthers} onSelect={onCloseOthers}>
                    <XIcon className="size-4" />
                    {t('closeOtherTabs')}
                </ContextMenuItem>
                {onDelete && <DeleteConversationItem kit={{ Item: ContextMenuItem, Separator: ContextMenuSeparator }} onDelete={onDelete} lockedReason={deleteLockedReason} />}
            </ContextMenuContent>
        </ContextMenu>
    )
}

/**
 * The main chat's tab sits outside the threads' scrolling row, so it never scrolls away nor closes.
 * A beam sets it apart from the threads' tabs: it spins in the brand color while it is the one open,
 * and pauses where it is in the default color otherwise. Two beams fade into each other, so the
 * color changes without the ring jumping.
 */
function MainChatTab({ active, unseen, onSelect, hasMenu, onMarkUnread, onReset }: { active: boolean; unseen: boolean; onSelect: () => void; hasMenu: boolean; onMarkUnread?: () => void; onReset?: () => void }) {
    const t = useTranslations('agent.openChatsTabs')
    const tReset = useTranslations('agent.resetGeneral')
    const animationPlayState = active ? 'running' : 'paused'
    const browser = use(RowContext).look === 'browser'
    const tab = (
        <button
            type="button"
            data-general-tab
            data-active={active}
            onClick={onSelect}
            className={cn(
                'relative flex shrink-0 items-center gap-1.5 text-xs font-semibold transition-colors duration-(--motion-fast) ease-standard',
                browser ? 'h-9 rounded-t-xl px-3.5' : 'h-7 rounded-md px-2.5',
                active ? 'text-foreground' : cn('text-muted-foreground hover:text-foreground', browser && 'hover:bg-(--shell-tab-ghost)')
            )}
        >
            {browser ? (
                active && <ActiveFill />
            ) : (
                <>
                    <BorderBeam pattern="arcs" animated className={cn('transition-opacity duration-500', active && 'opacity-0')} style={{ animationPlayState }} />
                    <BorderBeam pattern="arcs" tone="white" animated glow className={cn('transition-opacity duration-500', !active && 'opacity-0')} style={{ animationPlayState }} />
                </>
            )}
            <MessagesSquare className={cn('relative size-3.5 transition-colors', active && 'text-brand-text')} />
            <span className="relative">{t('general')}</span>
            <UnseenDot unseen={unseen} />
        </button>
    )
    if (!hasMenu && !onReset) return tab
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>{tab}</ContextMenuTrigger>
            <ContextMenuContent>
                {hasMenu && <MarkUnreadItem onSelect={onMarkUnread} />}
                {onReset && (
                    <ContextMenuItem onSelect={onReset}>
                        <RefreshCcwIcon className="size-4" />
                        {tReset('menu')}
                    </ContextMenuItem>
                )}
            </ContextMenuContent>
        </ContextMenu>
    )
}

function MarkUnreadItem({ onSelect }: { onSelect?: () => void }) {
    const t = useTranslations('agent.sessionRename')
    return (
        <ContextMenuItem disabled={!onSelect} onSelect={onSelect}>
            <CircleIcon className="size-4" />
            {t('markUnread')}
        </ContextMenuItem>
    )
}

function UnseenDot({ unseen }: { unseen: boolean }) {
    const t = useTranslations('agent.agentChatsList')
    return (
        <AnimatePresence initial={false}>
            {unseen && (
                <motion.span {...MOTION.pop} className="relative flex shrink-0">
                    <StatusDot tone="brand" label={t('notOpened')} />
                </motion.span>
            )}
        </AnimatePresence>
    )
}

// One element for the whole row, so it glides from the tab it leaves to the tab picked.
function ActiveFill() {
    const { look, fillId } = use(RowContext)
    if (look === 'browser')
        return (
            <motion.span aria-hidden layoutId={fillId} transition={TRANSITION.base} className="shell-tab absolute inset-x-0 top-0 -bottom-px rounded-t-xl border border-b-0 border-(--shell-edge) bg-shell-surface">
                <TabFoot side="start" />
                <TabFoot side="end" />
            </motion.span>
        )
    return <motion.span aria-hidden layoutId={fillId} transition={TRANSITION.base} className="absolute inset-0 rounded-md bg-muted" />
}

/**
 * A concave foot of the browser tab, drawn for the start side and mirrored for the end. It covers the
 * bottom of the tab's 1px side edge: from its top that edge leaves the vertical and curves out, until it
 * runs flat along the surface's hairline (half a pixel above the surface, the tab's bottom being 1px
 * into it). An SVG, as a radial gradient only draws that arc blurred and doubled.
 */
function TabFoot({ side }: { side: 'start' | 'end' }) {
    return (
        <svg aria-hidden viewBox="0 0 13 12" className={cn('pointer-events-none absolute bottom-0 h-3 w-[13px] overflow-visible', side === 'start' ? '-start-[13px] rtl:-scale-x-100' : '-end-[13px] -scale-x-100 rtl:scale-x-100')}>
            <path d="M12.5 0A12.5 10.75 0 0 1 0 10.75V12H13V0Z" className="fill-shell-surface" />
            <path d="M12.5 0A12.5 10.75 0 0 1 0 10.75" fill="none" strokeWidth={1} vectorEffect="non-scaling-stroke" className="stroke-(--shell-edge)" />
        </svg>
    )
}

// A conversation waiting for the person says so in words, the same chip as the coworker's line in the list; a live
// one keeps its dot.
function TabStateMark({ state }: { state: TabState }) {
    const locale = useLocale()
    if (state !== 'needs') return <StateDot state={state} />
    return <CoworkerStateChip state="waiting" count={0} locale={locale} large={false} />
}

export function StateDot({ state, className }: { state: TabState; className?: string }) {
    if (state === 'quiet') return null
    return (
        <span className={cn('relative flex size-1.5 shrink-0', className)}>
            {state === 'live' && <span className="absolute inset-0 animate-ping rounded-full bg-success/70" />}
            <span className={cn('relative size-1.5 rounded-full', state === 'live' ? 'bg-success' : 'bg-warning')} />
        </span>
    )
}
