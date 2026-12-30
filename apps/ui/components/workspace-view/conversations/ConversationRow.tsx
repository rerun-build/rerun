'use client'

import { coworkerNeedsYou, FOREMAN_AGENT_ID } from '@rerun/contracts'
import { shortRelativeTime } from '@rerun/i18n/format'
import { CoworkerFace, useCoworkerPortraits } from '@rerun/ui/inbox'
import { TRANSITION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'

import { Orb } from '@/components/foreman/Orb'
import { CoworkerStateChip } from '@/components/workspace-view/CoworkerStateChip'
import { cn } from '@/lib/utils'

import type { WorkspaceConversation } from './useWorkspaceConversations'

const FACE = { list: 32, phone: 44 }

/**
 * One conversation of the workspace: its title, then whose it is. The one on screen is lit, as the coworker opened is in the list.
 * `asleep`: the machine is away, every coworker sleeps, whatever its conversations last said.
 */
export function ConversationRow({ conversation, asleep, large, selectionId, onOpen }: { conversation: WorkspaceConversation; asleep: boolean; large: boolean; selectionId: string; onOpen: () => void }) {
    const locale = useLocale()
    const t = useTranslations('workspaceView.conversations')
    const { agentId, agentName, open } = conversation
    const state = asleep ? 'asleep' : conversation.state
    // General carries no title of its own: what was last said there names it.
    const title = conversation.general ? conversation.lastMessage || t('general') : conversation.title
    const bold = coworkerNeedsYou(state)

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-current={open ? 'true' : undefined}
            data-glide-row={open || large ? undefined : ''}
            className={cn('relative isolate flex w-full min-w-0 items-center rounded-lg text-start', large ? 'gap-4 px-5 py-[13px]' : 'gap-3 px-2 py-2', open ? 'text-accent-foreground' : large && 'hover:bg-accent')}
        >
            {open && <motion.span aria-hidden layoutId={selectionId} transition={TRANSITION.base} className="absolute inset-0 -z-10 rounded-lg bg-shell-selected shadow-shell-selected" />}
            <ConversationFace agentId={agentId} size={large ? FACE.phone : FACE.list} />
            <span className={cn('min-w-0 flex-1', large && 'space-y-1')}>
                <span className="flex items-baseline gap-2">
                    <span dir="auto" className={cn('min-w-0 flex-1 truncate rtl:text-right', large ? 'text-[17px] leading-[22px]' : 'text-sm leading-5', bold ? 'font-semibold' : 'font-medium')}>{title}</span>
                    <span className={cn('shrink-0 tabular-nums', large ? 'text-[15px] text-muted-foreground/60' : 'text-[11px] text-muted-foreground', bold && 'font-medium text-foreground')}>{shortRelativeTime(conversation.updatedAt, locale)}</span>
                </span>
                <span className={cn('flex items-center', large ? 'gap-2' : 'mt-0.5 gap-1.5')}>
                    <CoworkerStateChip state={state} count={1} locale={locale} large={large} />
                    <span dir="auto" className={cn('min-w-0 flex-1 truncate text-muted-foreground rtl:text-right', large ? 'text-[15px] leading-5' : 'text-[13px] leading-[18px]')}>{agentName}</span>
                </span>
            </span>
        </button>
    )
}

function ConversationFace({ agentId, size }: { agentId: string; size: number }) {
    const whiteLabel = useCoworkerPortraits() !== null
    return (
        <span className="flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
            {agentId === FOREMAN_AGENT_ID ? <Orb size={size - 4} paused facing="right" /> : <CoworkerFace agentId={agentId} size={whiteLabel ? size : size - 2} />}
        </span>
    )
}
