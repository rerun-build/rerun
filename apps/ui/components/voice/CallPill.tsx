'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useRef, type ReactNode, type RefObject } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { useHeldCall, type HeldCall } from '@/lib/voice/active-call'
import { MicIcon, PhoneIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { CallLight } from './CallLight'
import { CallFace, useCallClock, useCallStatus } from './call-parts'
import { useCallViewState } from './LiveCall'

function SmallRound({ label, on = false, danger = false, onClick, children }: { label: string; on?: boolean; danger?: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <TooltipLabeled label={label}>
            <Button
                variant="ghost"
                aria-label={label}
                aria-pressed={danger ? undefined : on}
                onClick={onClick}
                className={cn('size-8 shrink-0 rounded-full p-0', danger ? 'bg-destructive text-white hover:bg-destructive/90 hover:text-white' : on ? 'bg-foreground text-background hover:bg-foreground/90 hover:text-background' : 'bg-muted text-foreground hover:bg-accent/60')}
            >
                {children}
            </Button>
        </TooltipLabeled>
    )
}

function Pill({ call, bounds }: { call: HeldCall; bounds: RefObject<HTMLDivElement | null> }) {
    const t = useTranslations('chat.call')
    const state = useCallViewState(call.session, call.name)
    const status = useCallStatus(state)
    const elapsed = useCallClock(state.pickedUpAt)
    // A drag that ends on the face also clicks it: that click moved the pill, it does not bring the call
    // back. The mark goes once the release is over, so a drag that ended off the pill (stopped at an edge
    // of the window) never eats the next click.
    const dragged = useRef(false)

    return (
        <motion.div
            {...MOTION.rise}
            drag
            dragConstraints={bounds}
            dragElastic={0}
            dragMomentum={false}
            onDragStart={() => {
                dragged.current = true
            }}
            onDragEnd={() => {
                setTimeout(() => {
                    dragged.current = false
                }, 0)
            }}
            data-testid="call-pill"
            className="pointer-events-auto relative flex max-w-full cursor-grab items-center gap-2.5 rounded-full border border-border bg-background py-1.5 ps-2.5 pe-1.5 shadow-[var(--relief-subtle)] active:cursor-grabbing"
        >
            <CallLight phase={state.phase} level={state.level} />
            <button
                type="button"
                onClick={() => {
                    if (!dragged.current) call.reveal()
                }}
                aria-label={t('pill.back', { name: call.name })}
                className="flex min-w-0 items-center gap-2.5 rounded-full pe-1 text-start outline-none"
            >
                <CallFace agentId={call.agentId} phase={state.phase} level={state.level} size={28} />
                <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-sm font-medium text-foreground">{call.name}</span>
                    <span className={cn('truncate text-xs', state.problem ? 'text-destructive' : 'text-muted-foreground')} aria-live="polite">
                        {status}
                        {elapsed && <span className="tabular-nums"> · {elapsed}</span>}
                    </span>
                </span>
            </button>
            <SmallRound label={state.muted ? t('unmute') : t('mute')} on={state.muted} onClick={() => call.session.setMuted(!state.muted)}>
                <MicIcon className="size-3.5" />
            </SmallRound>
            <SmallRound label={t('end')} danger onClick={call.end}>
                <PhoneIcon className="size-3.5 rotate-135" />
            </SmallRound>
        </motion.div>
    )
}

// The call that goes on while its conversation is off screen, mounted once in the shell. It floats in the
// middle above where a chat's message box stands, can be dragged anywhere in the window, and a click on
// the coworker brings the call back.
export function CallPill() {
    const call = useHeldCall()
    const bounds = useRef<HTMLDivElement>(null)
    const shown = call && !call.onScreen ? call : null
    return (
        <div ref={bounds} className="pointer-events-none fixed inset-2 z-50 flex items-end justify-center pb-[calc(8.5rem+env(safe-area-inset-bottom))]">
            <AnimatePresence>{shown && <Pill key="call" call={shown} bounds={bounds} />}</AnimatePresence>
        </div>
    )
}
