'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ComponentProps, ReactNode } from 'react'

import { AlertBlock } from '@/components/chat/AlertBlock'
import { SkillProposalDock } from '@/components/chat/SkillProposalDock'

const SLIDE = { initial: { height: 0, opacity: 0 }, animate: { height: 'auto', opacity: 1 }, exit: { height: 0, opacity: 0 }, transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] as const } }

type AgentChatFooterProps = {
    agentId: string
    // An alert the coworker raised and nobody read yet, pinned while it keeps working.
    alert: ComponentProps<typeof AlertBlock> | null
    proposals: Omit<ComponentProps<typeof SkillProposalDock>, 'agentId'>
    // The offer to make the first real mission of a trial a routine (RoutineOfferDock).
    routineOffer?: ReactNode
    // The video call the coworker sits in, on the composer while it lasts.
    meeting?: ReactNode
    // The field at the bottom: the composer, the install's gate, or nothing while a request holds it.
    field: { key: 'composer' | 'install-gate'; content: ReactNode } | null
}

/** The bottom of a coworker's conversation: the unread alert, the routine offer, the pinned skill proposals, the live call, and the field. */
export function AgentChatFooter({ agentId, alert, proposals, routineOffer, meeting, field }: AgentChatFooterProps) {
    return (
        <div data-slot="chat-footer" className="border-t border-border p-3 *:mx-auto *:max-w-[var(--chat-column,none)]">
            <AnimatePresence initial={false}>
                {alert && (
                    <motion.div key="alert" {...SLIDE} className="overflow-hidden">
                        <AlertBlock {...alert} />
                    </motion.div>
                )}
            </AnimatePresence>
            {routineOffer}
            <SkillProposalDock agentId={agentId} {...proposals} />
            {meeting}
            <AnimatePresence initial={false} mode="popLayout">
                {field && (
                    <motion.div key={field.key} {...SLIDE} className={field.key === 'composer' ? 'overflow-hidden pb-px' : 'overflow-hidden'}>
                        {field.content}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}
