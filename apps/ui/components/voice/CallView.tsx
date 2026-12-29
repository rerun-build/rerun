'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

import { CallLight } from './CallLight'
import { CallCaptions, CallControls, CallFace, useCallClock, useCallStatus, type CallActions, type CallViewState } from './call-parts'

type CallViewProps = {
    agentId: string
    name: string
    state: CallViewState
    captions: boolean
    actions: CallActions
}

// A call of the desktop and web app: the conversation stays, the message box gives way to this bar and
// each turn lands in the thread above it.
export function CallView({ agentId, name, state, captions, actions }: CallViewProps) {
    const t = useTranslations('chat.call')
    const status = useCallStatus(state)
    const elapsed = useCallClock(state.pickedUpAt)
    return (
        <motion.div {...MOTION.rise} className="relative mx-auto flex w-full max-w-(--chat-column,48rem) flex-col gap-2 rounded-2xl border border-border bg-background p-2 shadow-[var(--relief-subtle)]">
            <CallLight phase={state.phase} level={state.level} />
            {captions && <CallCaptions state={state} className="px-2 pt-1 text-sm leading-snug" />}
            <div className="flex items-center gap-2.5">
                <span className="ps-1">
                    <CallFace agentId={agentId} phase={state.phase} level={state.level} size={32} />
                </span>
                <button type="button" onClick={actions.onInterrupt} aria-label={t('interrupt')} className="flex min-w-0 flex-1 flex-col items-start text-start outline-none">
                    <span className="truncate text-sm font-medium text-foreground">{name}</span>
                    <span className={cn('truncate text-xs', state.problem ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">
                        {status}
                        {elapsed && <span className="tabular-nums"> · {elapsed}</span>}
                    </span>
                </button>
                <CallControls state={state} captions={captions} actions={actions} />
            </div>
        </motion.div>
    )
}
