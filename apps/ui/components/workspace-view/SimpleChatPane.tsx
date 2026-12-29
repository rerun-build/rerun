'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { SLIDE } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { memo, useMemo, useState } from 'react'

import { AgentLockedOverlay } from '@/components/agent/AgentLockedOverlay'
import { AgentPanelChat } from '@/components/agent/AgentPanelChat'
import { SHELL_SURFACE } from '@/components/workspace-view/shell-surface'
import type { ChatsFilter } from '@/components/agent/sheet/AgentChatsList'
import { ChatPortrait } from '@/components/agent/sheet/ChatPortrait'
import { MachineTransitionOverlay } from '@/components/machine/MachineTransitionOverlay'
import { useMachineTransition } from '@/components/machine/useMachineTransition'
import { Skeleton, SkeletonChat } from '@/components/ui/skeleton'
import { useOpenedAgents } from '@/hooks/useOpenedAgents'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { ATTENTION_STATUSES } from '@/lib/board/attention'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'

type SimpleChatPaneProps = {
    chats: ChatsFilter | null
    onChatsChange: (chats: ChatsFilter | null) => void
    // The coworker a new conversation was asked for, until its chat has opened one.
    newThreadFor: string | null
    onNewThreadConsumed: () => void
    // A conversation one of the card's screens asked to open (a run in the activity, a thread).
    openSessionRequest: { sessionId: string; title: string; runId: string | null } | null
    onOpenSessionConsumed: () => void
    // Until the frame has picked who opens first: the middle shows the shape of a chat, not an invitation to pick one.
    settling: boolean
}

// A surface with no tabs above it takes the frame's margin at its top too.
const LONE_SURFACE = cn('absolute inset-x-0 bottom-0 top-1.5 flex flex-col md:top-2', SHELL_SURFACE)

/**
 * The middle of the Simple view: the open coworker's chat, its conversations as tabs on the frame above
 * it. The last few coworkers stay mounted behind it, hidden, so a reply still streaming is never cut;
 * switching from one to another cross-fades. Memoised: opening the card beside it re-renders neither it
 * nor the chats it holds.
 */
export const SimpleChatPane = memo(function SimpleChatPane({ chats, onChatsChange, newThreadFor, onNewThreadConsumed, openSessionRequest, onOpenSessionConsumed, settling }: SimpleChatPaneProps) {
    const t = useTranslations('workspaceView.chat')
    const tAgent = useTranslations('agent')
    const agents = useBoardStore(s => s.agents)
    const selectedAgentId = useBoardStore(s => s.selectedAgentId)
    const sessions = useBoardStore(s => s.sessions)
    const openedAgentIds = useOpenedAgents()
    const { access } = useWorkspaceAccess()
    const machineAway = useMachineTransition() !== null
    const agent = agents.find(a => a.id === selectedAgentId)
    // A coworker switched off, or a paused workspace, has nothing to show: its thread would describe one that runs.
    const locked = !!agent && (access !== 'live' || !!agent.disabledAt)
    const attentionCount = useMemo(() => sessions.filter(s => s.agentId === selectedAgentId && ATTENTION_STATUSES.has(s.status)).length, [sessions, selectedAgentId])
    // The coworker on screen when the page opens is simply there; every one picked after fades in.
    const [firstAgentId] = useState(selectedAgentId)
    const nameOf = (id: string) => agents.find(a => a.id === id)?.name ?? tAgent('panelsShared.yourCoworker')

    return (
        <section aria-label={agent?.name} className="relative isolate mx-1.5 mb-1.5 flex min-h-0 min-w-0 flex-1 flex-col [--background:var(--shell-frame)] md:ms-0 md:me-2 md:mb-2">
            {openedAgentIds.map(id => (
                <motion.div
                    key={id}
                    variants={SLIDE.variants}
                    custom={0}
                    initial={id === firstAgentId ? false : { opacity: 0 }}
                    animate={selectedAgentId === id ? 'shown' : 'kept'}
                    inert={selectedAgentId !== id}
                    className="absolute inset-0 flex flex-col"
                >
                    <AgentPanelChat
                        surfaceClassName={SHELL_SURFACE}
                        agentId={id}
                        agentName={nameOf(id)}
                        selected={selectedAgentId === id && !locked}
                        chats={selectedAgentId === id && !locked ? chats : null}
                        onCloseChats={() => onChatsChange(null)}
                        onOpenChats={() => onChatsChange('all')}
                        chatsAttention={selectedAgentId === id ? attentionCount : 0}
                        surfaceTop={selectedAgentId === id && locked ? undefined : <ChatPortrait face={<CoworkerFace agentId={id} size={44} alive />} name={nameOf(id)} />}
                        openSessionRequest={selectedAgentId === id ? openSessionRequest : null}
                        onOpenSessionConsumed={onOpenSessionConsumed}
                        newThreadRequest={newThreadFor === id}
                        onNewThreadConsumed={onNewThreadConsumed}
                    />
                </motion.div>
            ))}
            {agent && locked && <div className={cn('z-10', LONE_SURFACE)}>{access === 'live' ? <AgentLockedOverlay agent={agent} /> : <MachineTransitionOverlay />}</div>}
            {!agent &&
                (settling ? (
                    <ChatPaneSkeleton />
                ) : (
                    <div className={LONE_SURFACE}>{machineAway ? <MachineTransitionOverlay /> : <p className="m-auto px-6 text-center text-sm text-muted-foreground">{t('pick')}</p>}</div>
                ))}
        </section>
    )
})

const TAB_WIDTHS = ['w-16', 'w-28']

// The docked chat's frame: the tabs and the conversations button on the frame, then the surface with the
// conversation's column and the composer.
function ChatPaneSkeleton() {
    return (
        <div aria-hidden className="flex h-full flex-col">
            <div className="flex min-h-12 shrink-0 items-end gap-1 px-2 pb-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-1 px-3">
                    {TAB_WIDTHS.map(width => (
                        <Skeleton key={width} className={cn('h-7 rounded-md', width)} />
                    ))}
                </div>
                <Skeleton className="size-8 rounded-md" />
            </div>
            <div className={cn('flex min-h-0 flex-1 flex-col', SHELL_SURFACE)}>
                <div className="min-h-0 flex-1 overflow-hidden">
                    <SkeletonChat className="mx-auto w-full max-w-[calc(var(--chat-column-preference)_+_1.5rem)] px-3 py-4" />
                </div>
                <div className="px-3 pb-3 md:px-4 md:pb-4">
                    <div className="mx-auto flex max-w-(--chat-column-preference) flex-col gap-3 rounded-[calc(var(--shell-radius)+0.125rem)] bg-shell-composer p-2.5 shadow-shell-composer">
                        <Skeleton className="h-3.5 w-48" />
                        <div className="flex items-center justify-between pt-6">
                            <Skeleton className="h-6 w-28 rounded-md" />
                            <Skeleton className="size-8 rounded-md" />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
