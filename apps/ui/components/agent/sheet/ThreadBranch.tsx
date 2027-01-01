'use client'

import { Badge, Button, Stripes, TreeBranch } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion, type Transition } from 'motion/react'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { useLocale, useTranslations } from 'next-intl'
import { useCallback, useLayoutEffect, useState, type ReactNode, type Ref } from 'react'

import type { ThreadActivity, ThreadRow } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { LIVE_CARD, LiveThread, ThreadSourceIcon } from '@/components/agent/sheet/LiveThread'
import { StateDot } from '@/components/agent/sheet/OpenChatsTabs'
import { isPeekBusy, PeekReceipt, PeekRequest, PeekSkeleton, useHeldRevision, usePeekAnswer } from '@/components/notifications/PendingRequestPeekBody'
import { useInboxPeek } from '@/hooks/useInboxPeek'
import { ATTENTION_STATUSES } from '@/lib/board/attention'
import type { SessionStatus } from '@/lib/board/types'
import { PEEK_STATUSES } from '@/lib/chat/pending-request-peek'
import { ArrowRight, ChevronRightIcon } from '@/lib/icons'
import { shortRelativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'

export type ThreadState = 'live' | 'needs' | 'error' | 'done'

export function threadStateOf(status: SessionStatus): ThreadState {
    if (status === 'working') return 'live'
    if (status === 'error') return 'error'
    if (ATTENTION_STATUSES.has(status)) return 'needs'
    return 'done'
}

/** The same tones as the branches of a `call_agent` delegation (`SubRunTree`), plus orange for a thread waiting on us. */
const BRANCH_TONE: Record<ThreadState, string> = {
    live: 'border-brand/70',
    needs: 'border-attention/70',
    error: 'border-destructive/70',
    done: 'border-border',
}

const STATE_BADGE_TONE: Record<Exclude<ThreadState, 'done' | 'live'>, 'orange' | 'red'> = {
    needs: 'orange',
    error: 'red',
}

const THREAD_STRIPES_INK = 'color-mix(in oklab, var(--foreground) 6%, transparent)'

const ROW = 'group relative flex h-8 items-center gap-2 overflow-hidden px-2.5 text-start text-sm [&>:not(:first-child)]:relative'

const EXPANDED_MAX_WIDTH = 560
// `h-8`.
const ROW_HEIGHT = 32
// The row's indent under the bubble, `ps-7`.
const BRANCH_INDENT = 28
// Stands for the request of a row that waits, until it is read.
const REQUEST_UNREAD = ''

// One curve for the whole morph. The width, the height and the content move together, both ways: the
// body is revealed by its own growing height, never shown as an empty frame waiting for its content.
// Closing, the width waits a beat so the card folds before it narrows back to a row.
const EASE = [0.32, 0.72, 0, 1] as const
const GROW: Transition = { duration: 0.34, ease: EASE }
const SHRINK_WIDTH: Transition = { duration: 0.28, ease: EASE, delay: 0.08 }
const BODY_IN: Transition = { height: GROW, opacity: { duration: 0.22, ease: 'easeOut' } }
const BODY_OUT: Transition = { height: { duration: 0.28, ease: EASE }, opacity: { duration: 0.16, ease: 'easeIn' } }
const INSTANT: Transition = { duration: 0 }

/** The coworker whose thread it is: given, a thread that waits on an answer unfolds into its request instead of opening its tab. */
export type ThreadPeekOwner = { agentId: string; agentName: string }

// What stands in for the opening message when the hub never saw one: a run the engine started, a
// coworker's request, or a thread older than the column that keeps it.
function genericOpener(thread: ThreadRow, originAgentName: string | null, locale: string, t: ReturnType<typeof useTranslations<'agent.threadBranch.opener'>>): string {
    if (thread.source === 'schedule') return t('schedule', { name: thread.automationName ?? thread.title })
    if (thread.source === 'trigger') return t('trigger', { name: formatContact(thread.automationName ?? thread.title, locale) })
    if (thread.source === 'agent' || thread.source === 'delegate') return originAgentName ? t('askedBy', { name: originAgentName }) : t('askedByUnknown')
    return t('started')
}

/**
 * A thread in General: the message it opened with, in a small bubble, and under it the thread's
 * row, joined by a curve that leaves the bubble's bottom like a delegation's branches in
 * `SubRunTree`. The row is hatched rather than filled, so it never reads as one more bubble, and a
 * click on it opens the thread in its tab. With its `owner`, a row that waits on an answer grows
 * into its request instead, see `ThreadPeek`.
 */
export function ThreadBranch({ thread, onOpen, owner, activity }: { thread: ThreadRow; onOpen: () => void; owner?: ThreadPeekOwner; activity?: ThreadActivity }) {
    const tOpener = useTranslations('agent.threadBranch.opener')
    const locale = useLocale()
    const originAgentName = useOriginAgentName(thread)
    const opener = thread.firstMessage ?? genericOpener(thread, originAgentName, locale, tOpener)
    return (
        <div className="flex w-full flex-col gap-2" data-thread-row={thread.id}>
            {/* The clamp sits on an inner span: on the padded box itself, a third line would show through the bottom padding. Its right padding keeps the overhang of a last italic glyph. */}
            <div className={cn('w-fit max-w-full rounded-2xl rounded-es-md bg-muted px-3 py-1.5 text-xs text-foreground/80', !thread.firstMessage && 'text-muted-foreground italic')}>
                <span className="line-clamp-2 pe-0.5 break-words">{opener}</span>
            </div>
            <ThreadBranchRow thread={thread} owner={owner} activity={activity} onOpen={onOpen} />
        </div>
    )
}

/** The name of the coworker that opened the thread, as the board knows it. */
export function useOriginAgentName(thread: ThreadRow): string | null {
    return useBoardStore(s => (thread.originAgentId ? (s.agents.find(agent => agent.id === thread.originAgentId)?.name ?? null) : null))
}

/** The row of a thread under its opener, joined to it by the curve: a button, or with its `owner` a row that waits on an answer grows into its request, see `ThreadPeek`. */
export function ThreadBranchRow({ thread, onOpen, owner, activity }: { thread: ThreadRow; onOpen: () => void; owner?: ThreadPeekOwner; activity?: ThreadActivity }) {
    const state = threadStateOf(thread.status)
    const title = thread.automationName && thread.automationName !== thread.title ? thread.automationName : undefined
    const peekable = owner !== undefined && PEEK_STATUSES.has(thread.status)
    // Only a row that runs or waits on an answer, or did, carries the card: General hangs up to 200 threads,
    // and the others stay a plain button. Never taken back, so neither the receipt nor the fold is cut by a remount.
    const carded = owner !== undefined && (peekable || state === 'live')
    const [wasCarded, setWasCarded] = useState(carded)
    if (carded && !wasCarded) setWasCarded(true)
    return owner && wasCarded ? (
        <ThreadPeek thread={thread} state={state} peekable={peekable} owner={owner} activity={activity} title={title} onOpen={onOpen} />
    ) : (
        <ThreadCurve state={state}>
            <button type="button" onClick={onOpen} title={title} className={cn(ROW, 'max-w-full rounded-lg border border-border transition-colors hover:border-foreground/20')}>
                <RowStripes />
                <ThreadRowContent thread={thread} state={state} badged open={false} />
            </button>
        </ThreadCurve>
    )
}

/**
 * The row and the request it waits on, as one element: the row stays on top as its header. A click
 * on a row that waits on an answer unfolds the request under it, the row folds it back, the footer
 * goes to the conversation. Once answered, the receipt shows for a moment, then it folds back to a
 * row without its badge. The request is read as soon as the row waits, so the click unfolds it in
 * one movement. While the thread runs, the same element is the card of `LiveThread`.
 */
function ThreadPeek({ thread, state, peekable, owner, activity, title, onOpen }: { thread: ThreadRow; state: ThreadState; peekable: boolean; owner: ThreadPeekOwner; activity: ThreadActivity | undefined; title: string | undefined; onOpen: () => void }) {
    const t = useTranslations('notifications.inbox.peek')
    const reducedMotion = usePrefersReducedMotion()
    const [expanded, setExpanded] = useState(false)
    const [readAt, followRevision] = useHeldRevision(thread.updatedAt)
    const { peek, answer, decide } = useInboxPeek({ agentId: owner.agentId, sessionId: thread.id, engineSessionId: null }, peekable, readAt)
    const fold = useCallback(() => setExpanded(false), [])
    // The body that folds away keeps the receipt it was showing: the row is ready for the next request at once.
    const { phase, notice, attempt, submit, submitDecision, rearm } = usePeekAnswer({ answer, decide }, rearmAfterReceipt => {
        fold()
        rearmAfterReceipt()
    })
    const [measureColumn, columnWidth] = useMeasuredWidth()
    const [measureRow, rowWidth] = useMeasuredWidth()
    const sent = phase.step === 'sent' || phase.step === 'decided'
    const sending = phase.step === 'sending'
    const pending = peek.state === 'ready' ? peek.peek.pending : null
    const proposalId = peek.state === 'ready' ? (peek.peek.proposal?.id ?? null) : null
    followRevision(isPeekBusy(phase))

    // The row outlives its requests: the one it waits on now, null once it waits on none. What was
    // left of the previous one (a card left open, an answer that came too late) goes with it, so the
    // next request starts folded on a fresh form. An answer on its way keeps its card: the receipt folds it.
    const request = peekable ? (pending?.toolCallId ?? proposalId ?? REQUEST_UNREAD) : null
    const [shownRequest, setShownRequest] = useState(request)
    if (shownRequest !== request) {
        setShownRequest(request)
        if (!sending && !sent) {
            if (shownRequest === null || request === null) setExpanded(false)
            rearm()
        }
    }

    // The status may say the coworker is working again before the answer's own request comes back.
    const open = expanded && (peekable || sending || sent)
    // The column's width, minus the branch's indent: what the card takes once open, and the most a
    // row takes. Two px of border around the row's own width.
    const room = columnWidth === null ? null : columnWidth - BRANCH_INDENT
    const collapsedWidth = rowWidth === null ? null : Math.min(rowWidth + 2, room ?? Infinity)
    const openWidth = room === null ? null : Math.min(EXPANDED_MAX_WIDTH, room)
    const live = state === 'live' && !open
    const liveWidth = room === null ? null : Math.min(LIVE_CARD.maxWidth, room)
    const width = open ? openWidth : live ? liveWidth : collapsedWidth

    // `initial={false}` takes the first width for one already on screen and never writes it: it is set here, once.
    const [firstWidth, setFirstWidth] = useState<number | null>(null)
    if (firstWidth === null && width !== null) setFirstWidth(width)

    const toggle = () => (peekable || open ? setExpanded(!open) : onOpen())
    const openConversation = () => {
        fold()
        onOpen()
    }

    return (
        <ThreadCurve columnRef={measureColumn} state={sent ? 'done' : state}>
            <motion.div initial={false} style={{ width: firstWidth ?? undefined }} animate={width === null ? undefined : { width }} transition={reducedMotion ? INSTANT : open || live ? GROW : SHRINK_WIDTH} className={cn('relative w-fit max-w-full overflow-hidden rounded-lg border transition-[background-color,border-color,box-shadow] duration-300', open ? 'border-foreground/15 bg-card shadow-sm' : live ? 'group border-transparent' : 'border-border hover:border-foreground/20')}>
                {/* The row as it sits collapsed, on one line and never seen: its width is the one the element folds back to. */}
                <div ref={measureRow} aria-hidden className={cn(ROW, 'invisible absolute top-0 start-0 w-max whitespace-nowrap')}>
                    <ThreadRowContent thread={thread} state={state} badged={!sent} open={false} stretch />
                </div>
                <motion.button type="button" initial={false} animate={{ height: live ? LIVE_CARD.height : ROW_HEIGHT }} transition={reducedMotion ? INSTANT : GROW} aria-expanded={peekable ? open : undefined} onClick={toggle} title={title} className={cn(ROW, 'w-full')}>
                    <RowStripes />
                    <ThreadRowContent thread={thread} state={state} badged={!sent} open={open} stretch />
                </motion.button>
                <AnimatePresence initial={false}>{live && <LiveThread key="live" thread={thread} agentId={owner.agentId} activity={activity} />}</AnimatePresence>

                <AnimatePresence initial={false}>
                    {open && (
                        <motion.div key="request" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1, transition: reducedMotion ? INSTANT : BODY_IN }} exit={{ height: 0, opacity: 0, transition: reducedMotion ? INSTANT : BODY_OUT }} className="overflow-hidden">
                            {/* Laid out at its final width from the first frame: the frame reveals it as it widens, the text never reflows mid-morph. */}
                            <div style={{ width: openWidth === null ? undefined : openWidth - 2 }}>
                                <AnimatedSize transition={reducedMotion ? INSTANT : GROW}>
                                    <div className="flex flex-col gap-3 border-t border-border p-3">
                                        {peek.state === 'loading' ? (
                                            <PeekSkeleton />
                                        ) : sent ? (
                                            <div className="flex flex-col gap-2">
                                                <PeekReceipt phase={phase} pending={pending} agentId={owner.agentId} agentName={owner.agentName} />
                                            </div>
                                        ) : (
                                            <PeekRequest peek={peek} phase={phase} notice={notice} attempt={attempt} agentId={owner.agentId} agentName={owner.agentName} onSubmit={text => void submit(text)} onDecide={(id, decision) => void submitDecision(id, decision)} onDismiss={fold} />
                                        )}
                                    </div>
                                </AnimatedSize>
                                <div className="flex justify-end border-t border-border px-2 py-1.5">
                                    <Button size="sm" variant="ghost" onClick={openConversation}>
                                        {t('openConversation')}
                                        <ArrowRight className="size-3.5" />
                                    </Button>
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </motion.div>
        </ThreadCurve>
    )
}

// Widths are animated in pixels: `auto` and `fit-content` cannot be interpolated, and motion's `layout`
// scales the content while it runs, which stretches the row's text.
function useMeasuredWidth(): [(element: HTMLDivElement | null) => void, number | null] {
    const [element, setElement] = useState<HTMLDivElement | null>(null)
    const [value, setValue] = useState<number | null>(null)
    useLayoutEffect(() => {
        if (!element) return
        const measure = () => setValue(element.offsetWidth)
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        measure()
        return () => observer.disconnect()
    }, [element])
    return [setElement, value]
}

// From the opener above, into the row: one bend, rising into the gap over the row.
const THREAD_CURVE = { x: '0.875rem', top: '-0.5rem', bend: '0.625rem', radius: '0.375rem', reach: '0.75rem' }

function ThreadCurve({ state, columnRef, children }: { state: ThreadState; columnRef?: Ref<HTMLDivElement>; children: ReactNode }) {
    return (
        <TreeBranch ref={columnRef} last geometry={THREAD_CURVE} lineClassName={cn('transition-colors duration-500', BRANCH_TONE[state])} className="w-full ps-7">
            {children}
        </TreeBranch>
    )
}

// Turned half a turn, the hatch keeps its slant and fades toward the title instead of the chevron.
function RowStripes() {
    return <Stripes fade="right" color={THREAD_STRIPES_INK} band={4} period={8} className="rotate-180 opacity-60 transition-opacity group-hover:opacity-100" />
}

// `stretch` pushes the time and the chevron to the right edge of a row that widens into a card.
function ThreadRowContent({ thread, state, badged, open, stretch = false }: { thread: ThreadRow; state: ThreadState; badged: boolean; open: boolean; stretch?: boolean }) {
    const t = useTranslations('agent.threadBranch')
    const locale = useLocale()
    const badge = badged && (state === 'needs' || state === 'error') ? { label: t(state), tone: STATE_BADGE_TONE[state] } : null
    return (
        <>
            {state === 'live' && <StateDot state="live" />}
            <ThreadSourceIcon thread={thread} />
            <span className={cn('min-w-0 truncate font-medium', stretch && 'flex-1', thread.outcome === 'failed' && 'text-destructive', thread.outcome === 'nothing' && 'text-muted-foreground')}>{formatContact(thread.title, locale)}</span>
            {badge && (
                <Badge size="xs" tone={badge.tone} glow={false} className="shrink-0">
                    {badge.label}
                </Badge>
            )}
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shortRelativeTime(thread.createdAt, locale)}</span>
            <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform duration-300', open ? 'rotate-90 rtl:-rotate-90' : 'group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5')} />
        </>
    )
}
