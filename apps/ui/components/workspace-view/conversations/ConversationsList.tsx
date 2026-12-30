'use client'

import { coworkerNeedsYou, FOREMAN_AGENT_ID } from '@rerun/contracts'
import { groupByDay } from '@rerun/i18n/format'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { Glide } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useId, useRef } from 'react'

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

import { ConversationRow } from './ConversationRow'
import { useOpenWorkspaceConversation, useWorkspaceConversations, type WorkspaceConversation } from './useWorkspaceConversations'

const SKELETONS = 6

// The Chief of Staff's General is its tile above the list. A routine's runs stay out until asked for, but one
// that waits on the person or was not opened yet is always there, and stays while it is the one on screen.
function isListed(conversation: WorkspaceConversation, routines: boolean): boolean {
    if (conversation.general && conversation.agentId === FOREMAN_AGENT_ID) return false
    return routines || !conversation.routine || conversation.open || coworkerNeedsYou(conversation.state)
}

/** The conversations of every coworker in one list, by day, the Chief of Staff above them. A click opens one on its coworker's chat. */
export function ConversationsList({ routines, large = false }: { routines: boolean; large?: boolean }) {
    const t = useTranslations('workspaceView.conversations')
    const locale = useLocale()
    const conversations = useWorkspaceConversations(routines)
    const failed = useWorkspaceConversationsStore(s => s.failed && !s.rows)
    const open = useOpenWorkspaceConversation()
    const asleep = useMachineAway() !== null
    const selectionId = useId()
    const shown = conversations?.filter(conversation => isListed(conversation, routines))
    const foremanThreadOpen = shown?.some(conversation => conversation.open && conversation.agentId === FOREMAN_AGENT_ID) ?? false
    return (
        <div className="relative pb-2">
            <Glide className="bg-accent" />
            {!large && <ForemanTile lit={!foremanThreadOpen} />}
            {!shown && (failed ? <LoadFailed label={t('loadFailed')} onRetry={reloadConversations} /> : <ConversationSkeletons large={large} />)}
            {shown?.length === 0 && <p className="px-3 py-10 text-center text-xs text-muted-foreground">{t('empty')}</p>}
            {groupByDay(shown ?? [], iso => messageDayLabel(iso, locale)).map(({ day, entries }) => (
                <section key={day} aria-label={day}>
                    <p className={cn('pt-3 pb-1 font-medium text-muted-foreground', large ? 'px-5 text-[13px]' : 'px-2 text-[11px]')}>{day}</p>
                    <AnimatedList as="ul" appearOnMount={false} className="space-y-0.5">
                        {entries.map(conversation => (
                            <AnimatedListItem as="li" key={conversation.id}>
                                <ConversationRow conversation={conversation} asleep={asleep} large={large} selectionId={selectionId} onOpen={() => open(conversation)} />
                            </AnimatedListItem>
                        ))}
                    </AnimatedList>
                </section>
            ))}
            <OlderConversations large={large} />
        </div>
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
