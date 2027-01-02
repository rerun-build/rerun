'use client'

import { coworkerNeedsYou, FOREMAN_AGENT_ID, withPinned } from '@rerun/contracts'
import { groupByDay } from '@rerun/i18n/format'
import { AnimatedList, AnimatedListItem, clippedWhileMoving, DURATION, MOTION, prefersReducedMotion } from '@rerun/ui/motion'
import { Glide } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { useMachineAway } from '@/components/machine/useMachineTransition'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { ForemanTile } from '@/components/workspace-view/ForemanTile'
import { FilterIcon } from '@/lib/icons'
import { useLoadMoreOnScroll } from '@/hooks/useLoadMoreOnScroll'
import { messageDayLabel } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useWorkspaceConversationsStore } from '@/stores/workspace-conversations.store'

import type { ConversationActions } from './ConversationMenu'
import { ConversationRow } from './ConversationRow'
import { PinnedConversations } from './PinnedConversations'
import { useConversationActions, useOpenWorkspaceConversation, usePinnedConversationIds, useWorkspaceConversations, type WorkspaceConversation } from './useWorkspaceConversations'

const SKELETONS = 6

// The Chief of Staff's General is its tile above the list. A routine's runs stay out until asked for, but one
// that waits on the person, was not opened yet or is pinned is always there, and stays while it is the one on screen.
function isListed(conversation: WorkspaceConversation, routines: boolean, pinned: boolean): boolean {
    if (conversation.general && conversation.agentId === FOREMAN_AGENT_ID) return false
    return routines || pinned || !conversation.routine || conversation.open || coworkerNeedsYou(conversation.state)
}

/** The conversations of every coworker in one list, by day, the Chief of Staff above them. A click opens one on its coworker's chat. */
export function ConversationsList({ routines, large = false }: { routines: boolean; large?: boolean }) {
    const conversations = useWorkspaceConversations(routines)
    const failed = useWorkspaceConversationsStore(s => s.failed && !s.rows)
    const open = useOpenWorkspaceConversation()
    const asleep = useMachineAway() !== null
    const pinnedIds = usePinnedConversationIds(conversations)
    const { actionsFor, dialog } = useConversationActions(pinnedIds)
    const shown = conversations?.filter(conversation => isListed(conversation, routines, pinnedIds.includes(conversation.id))) ?? null
    const before = useWorkspaceConversationsStore(s => s.before)
    const foremanThreadOpen = shown?.some(conversation => conversation.open && conversation.agentId === FOREMAN_AGENT_ID) ?? false
    return (
        <>
            <ConversationsListView conversations={shown} pinnedIds={pinnedIds} before={before} actionsFor={actionsFor} failed={failed} asleep={asleep} large={large} top={!large && <ForemanTile lit={!foremanThreadOpen} />} foot={<OlderConversations large={large} />} onOpen={open} />
            {dialog}
        </>
    )
}

type ConversationsListViewProps = {
    // Null while they load.
    conversations: WorkspaceConversation[] | null
    // In the order they were pinned.
    pinnedIds: readonly string[]
    // The date the pages read so far go back to; null once they hold everything.
    before: string | null
    actionsFor: (conversation: WorkspaceConversation) => ConversationActions
    failed: boolean
    asleep: boolean
    large: boolean
    top: ReactNode
    foot: ReactNode
    onOpen: (conversation: WorkspaceConversation) => void
}

/** The list as it is drawn: the pinned conversations first, wherever their last message puts them, then the others by day. */
function ConversationsListView({ conversations, pinnedIds, before, actionsFor, failed, asleep, large, top, foot, onOpen }: ConversationsListViewProps) {
    const t = useTranslations('workspaceView')
    const locale = useLocale()
    const selectionId = useId()
    const listRef = useRef<HTMLDivElement>(null)
    const opened = conversations?.find(conversation => conversation.open)
    const openId = opened?.id
    // Read on its own, past the pages: each page that fills the gap lands above its row and pushes it away.
    const gapFrom = opened && before && !pinnedIds.includes(opened.id) && Date.parse(opened.updatedAt) < Date.parse(before) ? before : null
    const revealed = useRef(false)
    // Opened from a tab, its row may sit far down the list. Shown again once the rows around it stopped moving.
    useEffect(() => {
        if (!openId) return
        const behavior = revealed.current && !prefersReducedMotion() ? 'smooth' : 'auto'
        const reveal = () => listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', behavior })
        reveal()
        const settled = setTimeout(() => {
            revealed.current = true
            reveal()
        }, DURATION.base * 1000)
        return () => clearTimeout(settled)
    }, [openId, gapFrom])
    // A card that comes in under the list, or a shorter window, takes its room from the bottom: the lit row stays in sight.
    useEffect(() => {
        const scroller = listRef.current?.parentElement
        if (!scroller || !openId || large) return
        let height = scroller.clientHeight
        const observer = new ResizeObserver(() => {
            const lost = height - scroller.clientHeight
            height = scroller.clientHeight
            const lit = listRef.current?.querySelector('[aria-current="true"]')
            if (lost <= 0 || !lit) return
            const list = scroller.getBoundingClientRect()
            const row = lit.getBoundingClientRect()
            if (row.bottom > list.top && row.top < list.bottom + lost) lit.scrollIntoView({ block: 'nearest' })
        })
        observer.observe(scroller)
        return () => observer.disconnect()
    }, [openId, large])
    const { pinned, others } = withPinned(conversations ?? [], pinnedIds)
    const row = (conversation: WorkspaceConversation) => (
        <AnimatedListItem as="li" key={conversation.id}>
            <ConversationRow conversation={conversation} asleep={asleep} large={large} selectionId={selectionId} actions={actionsFor(conversation)} onOpen={() => onOpen(conversation)} />
        </AnimatedListItem>
    )
    return (
        <div ref={listRef} className="relative pb-2">
            <Glide className="bg-accent" />
            {top}
            {!conversations && (failed ? <LoadFailed label={t('conversations.loadFailed')} onRetry={reloadConversations} /> : <ConversationSkeletons large={large} />)}
            {conversations?.length === 0 && <p className="px-3 py-10 text-center text-xs text-muted-foreground">{t('conversations.empty')}</p>}
            {conversations && (
                <AnimatePresence initial={false}>
                    {pinned.length > 0 && (
                        <motion.div key="pinned" {...clippedWhileMoving(MOTION.collapse)}>
                            <PinnedConversations conversations={pinned} asleep={asleep} large={large} selectionId={selectionId} actionsFor={actionsFor} onOpen={onOpen} />
                        </motion.div>
                    )}
                </AnimatePresence>
            )}
            {groupByDay(others, iso => messageDayLabel(iso, locale)).map(({ day, entries }) => (
                <DaySection key={day} label={day} large={large}>
                    {entries.map(row)}
                </DaySection>
            ))}
            {foot}
        </div>
    )
}

function DaySection({ label, large, children }: { label: string; large: boolean; children: ReactNode }) {
    return (
        <section aria-label={label}>
            <p className={cn('pt-3 pb-1 font-medium text-muted-foreground', large ? 'px-5 text-[13px]' : 'px-2 text-[11px]')}>{label}</p>
            <AnimatedList as="ul" appearOnMount={false} className="space-y-0.5">
                {children}
            </AnimatedList>
        </section>
    )
}

const reloadConversations = () => void useWorkspaceConversationsStore.getState().reload()
const loadOlderConversations = () => void useWorkspaceConversationsStore.getState().loadOlder()

function OlderConversations({ large }: { large: boolean }) {
    const t = useTranslations('workspaceView.conversations')
    const hasOlder = useWorkspaceConversationsStore(s => s.before !== null)
    const loading = useWorkspaceConversationsStore(s => s.loadingOlder)
    const failed = useWorkspaceConversationsStore(s => s.olderFailed)
    const loaded = useWorkspaceConversationsStore(s => s.rows?.size ?? 0)
    const sentinelRef = useRef<HTMLDivElement>(null)
    useLoadMoreOnScroll({ sentinelRef, enabled: hasOlder && !loading && !failed, loaded, loadMore: loadOlderConversations })
    if (!hasOlder) return null
    if (failed) return <LoadFailed label={t('loadFailed')} onRetry={loadOlderConversations} />
    return (
        <div ref={sentinelRef} className="min-h-px">
            {loading && <ConversationSkeletons large={large} rows={2} />}
        </div>
    )
}

function LoadFailed({ label, onRetry }: { label: string; onRetry: () => void }) {
    const t = useTranslations('workspaceView.conversations')
    return (
        <div role="alert" className="flex flex-col items-center gap-2 px-3 py-6 text-center text-xs text-muted-foreground">
            {label}
            <Button size="xs" variant="outline" onClick={onRetry}>
                {t('retry')}
            </Button>
        </div>
    )
}

export function ConversationsFilter({ routines, onRoutinesChange }: { routines: boolean; onRoutinesChange: (routines: boolean) => void }) {
    const t = useTranslations('workspaceView.conversations')
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={t('filter')} className={cn(routines && 'text-foreground')}>
                    <FilterIcon className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto">
                <DropdownMenuCheckboxItem checked={routines} onCheckedChange={onRoutinesChange}>
                    {t('routines')}
                </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

function ConversationSkeletons({ large, rows = SKELETONS }: { large: boolean; rows?: number }) {
    return (
        <div aria-hidden className={cn('space-y-1 pt-3', large && 'px-3')}>
            {Array.from({ length: rows }, (_, index) => (
                <div key={index} className="flex items-center gap-3 px-2 py-2">
                    <Skeleton className="size-8 shrink-0 rounded-md" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                        <Skeleton className="h-3.5 w-40 max-w-full" />
                        <Skeleton className="h-3 w-24" />
                    </div>
                </div>
            ))}
        </div>
    )
}
