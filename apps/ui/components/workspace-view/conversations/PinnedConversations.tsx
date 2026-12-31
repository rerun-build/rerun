'use client'

import type { CoworkerState } from '@rerun/contracts'
import { MOTION, TRANSITION } from '@rerun/ui/motion'
import { StatusDot, type StatusDotTone } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

import { ConversationContextMenu, type ConversationActions } from './ConversationMenu'
import { ConversationFace } from './ConversationRow'
import type { WorkspaceConversation } from './useWorkspaceConversations'

type PinnedProps = {
    conversations: WorkspaceConversation[]
    asleep: boolean
    large: boolean
    selectionId: string
    actionsFor: (conversation: WorkspaceConversation) => ConversationActions
    onOpen: (conversation: WorkspaceConversation) => void
}

const DOT_TONES: Partial<Record<CoworkerState, StatusDotTone>> = { waiting: 'attention', error: 'destructive', working: 'success', done: 'brand' }

// General is known by its coworker, any other conversation by its title.
const nameOf = (conversation: WorkspaceConversation) => (conversation.general ? conversation.agentName : conversation.title)

/** The pinned conversations as faces side by side, a dot on the one with news. */
export function PinnedConversations({ conversations, asleep, large, selectionId, actionsFor, onOpen }: PinnedProps) {
    const t = useTranslations('workspaceView')
    return (
        <ul aria-label={t('phone.pinned')} className={cn('relative grid grid-cols-4 gap-0.5 pt-2', large && 'px-3')}>
            <AnimatePresence initial={false} mode="popLayout">
                {conversations.map(conversation => {
                    const state = asleep ? 'asleep' : conversation.state
                    const tone = DOT_TONES[state]
                    return (
                        <motion.li key={conversation.id} layout="position" {...MOTION.pop}>
                            <ConversationContextMenu actions={actionsFor(conversation)}>
                                <button type="button" title={nameOf(conversation)} onClick={() => onOpen(conversation)} aria-current={conversation.open ? 'true' : undefined} data-glide-row={conversation.open ? undefined : ''} className="relative isolate flex w-full min-w-0 scroll-my-8 flex-col items-center gap-1 rounded-lg px-1 py-2">
                                    {conversation.open && <motion.span aria-hidden layoutId={selectionId} transition={TRANSITION.base} className="absolute inset-0 -z-10 rounded-lg bg-shell-selected shadow-shell-selected" />}
                                    <span className="relative">
                                        <ConversationFace agentId={conversation.agentId} size={large ? 56 : 36} />
                                        <AnimatePresence initial={false}>
                                            {tone && (
                                                <motion.span key={state} {...MOTION.pop} className="absolute -end-0.5 -top-0.5 flex rounded-full ring-2 ring-shell-frame">
                                                    <StatusDot tone={tone} pulse={state === 'working'} />
                                                </motion.span>
                                            )}
                                        </AnimatePresence>
                                    </span>
                                    <span dir="auto" className={cn('w-full truncate text-center', large ? 'text-[13px] leading-5' : 'text-[11px] leading-4', conversation.open ? 'text-foreground' : 'text-muted-foreground')}>{nameOf(conversation)}</span>
                                </button>
                            </ConversationContextMenu>
                        </motion.li>
                    )
                })}
            </AnimatePresence>
        </ul>
    )
}
