'use client'

import { COWORKER_DOCK_FOREMAN_ID, type CrewMember } from '@rerun/contracts'
import { formatDuration } from '@rerun/i18n/format'
import { AttentionBuddy } from '@rerun/ui/inbox'
import { AgentBuddy, type BuddyMood } from '@rerun/ui/iso-grid'
import { Button, GlassStatus, Kbd } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Orb } from '@/components/foreman/Orb'
import { XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { sinceMs, type IslandDone, type IslandRequest } from './island-model'

// The Chief of Staff wears its orb, as on the dock; a coworker its buddy.
export function CrewBuddy({ id, mood, size }: { id: string; mood: BuddyMood; size: number }) {
    if (id === COWORKER_DOCK_FOREMAN_ID) return <Orb size={size} state={mood === 'working' ? 'thinking' : 'idle'} facing="right" />
    return <AgentBuddy agentId={id} mood={mood} size={size} facing="right" />
}

// The two sides of the notch, level with the menu bar: what stays visible while the island rests.
export function Wings({ gap, height, left, right }: { gap: number; height: number; left?: ReactNode; right?: ReactNode }) {
    return (
        <div className="flex items-center" style={{ height }}>
            <div className="flex min-w-0 flex-1 items-center justify-start gap-1.5 ps-2.5">{left}</div>
            <div aria-hidden className="shrink-0" style={{ width: gap }} />
            <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 pe-3">{right}</div>
        </div>
    )
}

// What the island holds blurs out as the next thing blurs in, while the shape springs around it.
export function Swap({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
    return (
        <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
                key={id}
                initial={{ opacity: 0, filter: 'blur(8px)', scale: 0.96 }}
                animate={{ opacity: 1, filter: 'blur(0px)', scale: 1 }}
                exit={{ opacity: 0, filter: 'blur(6px)', scale: 0.98 }}
                transition={{ duration: 0.24, ease: 'easeOut' }}
                className={cn('absolute inset-0', className)}
            >
                {children}
            </motion.div>
        </AnimatePresence>
    )
}

function Elapsed({ member, now }: { member: CrewMember; now: number }) {
    const locale = useLocale()
    if (!member.since) return null
    return <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDuration(sinceMs(member.since, now), locale)}</span>
}

export function CrewStateDot({ state }: { state: CrewMember['state'] }) {
    return <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', state === 'waiting' ? 'bg-attention' : state === 'error' ? 'bg-destructive' : 'animate-pulse bg-info')} />
}

/** One coworker of the crew on a line: its buddy, its name, what it does now, for how long. */
export function CrewMemberRow({ member, now, onOpen }: { member: CrewMember; now: number; onOpen?: (member: CrewMember) => void }) {
    return (
        <button type="button" onClick={() => onOpen?.(member)} className="flex w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-start transition-colors hover:bg-white/8">
            <CrewBuddy id={member.id} mood={member.state} size={30} />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <span className="truncate">{member.name}</span>
                    <CrewStateDot state={member.state} />
                </span>
                <span className="truncate text-xs text-muted-foreground">{member.line}</span>
            </span>
            <Elapsed member={member} now={now} />
        </button>
    )
}

type RequestCardProps = {
    request: IslandRequest
    onAnswer?: (request: IslandRequest, answer: string) => void
    onOpen?: (request: IslandRequest) => void
    onDismiss?: (request: IslandRequest) => void
}

/** A request answered in the island: allow or deny, or one of the options, each with its shortcut; or folded away for later. */
export function RequestCard({ request, onAnswer, onOpen, onDismiss }: RequestCardProps) {
    const t = useTranslations('desktopShell.notchIsland')
    const answer = (value: string) => onAnswer?.(request, value)
    const busy = request.busy === true
    return (
        <div className="flex h-full flex-col gap-2 px-4 pt-1.5 pb-3">
            <div className="flex items-start gap-3">
                <AttentionBuddy agentId={request.agentId} status={request.status} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">{request.status === 'awaiting_approval' ? t('needsGo', { name: request.name }) : t('asks', { name: request.name })}</span>
                    <p title={request.text} className="truncate text-sm text-muted-foreground">
                        {request.text}
                    </p>
                </div>
                <Button variant="ghost" size="icon-xs" aria-label={t('dismiss')} title={t('dismiss')} onClick={event => event.detail <= 1 && onDismiss?.(request)} className="-me-1.5 shrink-0 rounded-full text-muted-foreground hover:bg-white/8 hover:text-foreground">
                    <XIcon />
                </Button>
            </div>
            {request.open ? (
                <div className="mt-auto flex justify-end">
                    <Button size="sm" onClick={() => onOpen?.(request)} className="rounded-full">
                        {t('openInRerun')}
                    </Button>
                </div>
            ) : request.options?.length ? (
                <div className="flex flex-col gap-1">
                    {request.options.map((option, index) => (
                        <button key={option} type="button" disabled={busy} onClick={() => answer(option)} className="flex h-7 items-center gap-2 rounded-lg bg-white/6 px-3 text-start text-sm text-foreground transition-colors hover:bg-white/12">
                            <span className="min-w-0 flex-1 truncate">{option}</span>
                            <Kbd className="border-white/10 bg-white/8 text-[10px] text-muted-foreground shadow-none">⌘{index + 1}</Kbd>
                        </button>
                    ))}
                </div>
            ) : (
                <div className="mt-auto flex justify-end gap-2">
                    <Button variant="secondary" size="sm" disabled={busy} onClick={() => answer('deny')} className="rounded-full">
                        {t('deny')}
                        <Kbd className="ms-1 border-0 bg-transparent px-0 text-[10px] text-muted-foreground shadow-none">⌘N</Kbd>
                    </Button>
                    <Button size="sm" disabled={busy} onClick={() => answer('allow')} className="rounded-full">
                        {t('allow')}
                        <Kbd className="ms-1 border-0 bg-transparent px-0 text-[10px] text-primary-foreground/60 shadow-none">⌘Y</Kbd>
                    </Button>
                </div>
            )}
        </div>
    )
}

// The card above, line by line: its padding, the name and the question, then the options (28 + 4 apart)
// or one row of buttons (28).
export function requestHeight(request: IslandRequest) {
    return request.options?.length ? 64 + request.options.length * 32 : 96
}

/** A run that ended: who finished what, and a click back to the chat. */
export function DoneCard({ done, onOpen }: { done: IslandDone; onOpen?: (done: IslandDone) => void }) {
    const t = useTranslations('desktopShell.notchIsland')
    return (
        <button type="button" onClick={() => onOpen?.(done)} className="flex h-full w-full items-center gap-3 px-4 pt-1 pb-3 text-start">
            <span className="relative">
                <CrewBuddy id={done.agentId} mood="idle" size={32} />
                <GlassStatus tone="success" size="xs" animated className="absolute -end-1 -bottom-1" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium text-foreground">{t('finished', { name: done.name })}</span>
                <span className="truncate text-xs text-muted-foreground">{done.title}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{t('clickToOpen')}</span>
        </button>
    )
}

// Looks like a field, opens Quick ask: the island never takes the keyboard from the app in front.
export function AskField({ shortcut, onAsk }: { shortcut?: string | null; onAsk?: () => void }) {
    const t = useTranslations('desktopShell.notchIsland')
    return (
        <button type="button" onClick={onAsk} className="flex h-9 w-full items-center gap-2 rounded-full bg-white/8 ps-4 pe-1.5 text-start text-sm text-muted-foreground transition-colors hover:bg-white/12">
            <span className="min-w-0 flex-1 truncate">{t('askChief')}</span>
            {shortcut && <Kbd className="border-white/10 bg-white/8 text-[10px] text-muted-foreground shadow-none">{shortcut}</Kbd>}
        </button>
    )
}
