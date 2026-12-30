'use client'

import { AnimatePresence, motion } from 'motion/react'
import { memo, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'

import { ChevronRightIcon, CircleCheckIcon } from '../icons'
import { useKitTranslations, useUiLocale } from '../locale'
import { MOTION } from '../motion'
import { Button, GlassStatus } from '../primitives'
import { AnimatedSize } from '../steps'
import { shortRelativeTime } from '../time'
import { AttentionBuddy } from './AttentionBuddy'
import { MemberAvatar } from './MemberAvatar'
import { SystemMark } from './SystemMark'
import { statusSentence } from './status-sentence'
import type { InboxEntry, RowDecisionProps } from './types'
import { useDeferredRows } from './useDeferredRows'

// Long enough to read the receipt, short enough that the row is gone before the next look.
const RECEIPT_MS = 1400

type WaitingListProps<T extends InboxEntry> = {
    items: T[]
    /** Back scrolled down from a detail: every row is needed at once. */
    startWithAllRows: boolean
    onOpen: (item: T) => void
    Decision?: ComponentType<RowDecisionProps<T>>
    onHold: (item: T, held: boolean) => void
    onSettled: (item: T) => void
    /** False leaves the list empty rather than saying « All settled »: something else still speaks above it. */
    showSettled?: boolean
    /** Puts the row aside without an answer. Without it a row has no such button. */
    onMarkRead?: (item: T) => void
}

/** One list, no sections: a row folds away once settled, « All settled » once nothing is left. */
export function WaitingList<T extends InboxEntry>({ items, startWithAllRows, onOpen, Decision, onHold, onSettled, showSettled = true, onMarkRead }: WaitingListProps<T>) {
    const budget = useDeferredRows(startWithAllRows)
    return (
        <AnimatePresence initial={false} mode="popLayout">
            {items.length === 0 ? (
                showSettled && <AllSettled key="settled" />
            ) : (
                <motion.div key="list" {...MOTION.fade} className="flex flex-col">
                    <AnimatePresence initial={false}>
                        {items.slice(0, budget).map(item => (
                            <motion.div key={item.id} layout="position" {...MOTION.collapse} className="overflow-hidden">
                                <WaitingRow item={item} onOpen={onOpen} Decision={Decision} onHold={onHold} onSettled={onSettled} onMarkRead={onMarkRead} />
                            </motion.div>
                        ))}
                    </AnimatePresence>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

function AllSettled() {
    const t = useKitTranslations()
    return (
        <motion.div {...MOTION.fade} className="flex flex-col items-center gap-2 px-6 py-7 text-center">
            <GlassStatus size="lg" animated />
            <span className="text-sm font-medium text-foreground">{t('inbox.settled')}</span>
        </motion.div>
    )
}

type WaitingRowProps<T extends InboxEntry> = {
    item: T
    onOpen: (item: T) => void
    /** The answers the row can be settled with, if any: a component the app brings. */
    Decision?: ComponentType<RowDecisionProps<T>>
    /** While an answer is on its way or its receipt shows: the list keeps the row as it is. */
    onHold: (item: T, held: boolean) => void
    /** Once its receipt has been read: the list folds the row away. */
    onSettled: (item: T) => void
    onMarkRead?: (item: T) => void
}

/**
 * One thing that waits on the person: who, where when it is not obvious, when, two lines of what it
 * says, and the buttons that settle it when there is a decision to make. The whole row opens the
 * conversation; its buttons answer without leaving the list. They are not inside the row's button,
 * which would hide them from a screen reader: that button stretches over the row, they sit above it.
 */
// `memo` drops the type parameter: the cast gives it back, so a row hands its caller the item type it was given.
const WaitingRow = memo(function WaitingRow({ item, onOpen, Decision, onHold, onSettled, onMarkRead }: WaitingRowProps<InboxEntry>) {
    const t = useKitTranslations()
    const locale = useUiLocale()
    // A receipt belongs to the request it answered: the same conversation asking again shows its new buttons.
    const version = `${item.status}@${item.updatedAt ?? ''}`
    const [answered, setAnswered] = useState<{ version: string; receipt: string } | null>(null)
    const receipt = answered?.version === version ? answered.receipt : null
    // The list hands a new item on each read: the receipt's timer must not start again with it.
    const settleRef = useRef(() => onSettled(item))
    const holdRef = useRef((held: boolean) => onHold(item, held))
    useEffect(() => {
        settleRef.current = () => onSettled(item)
        holdRef.current = held => onHold(item, held)
    })
    useEffect(() => {
        if (!receipt) return
        const timer = setTimeout(() => settleRef.current(), RECEIPT_MS)
        return () => clearTimeout(timer)
    }, [receipt])

    const markRead = onMarkRead
        ? () => {
              onMarkRead(item)
              settleRef.current()
          }
        : null
    const label = t('inbox.markRead')

    return (
        <div className="group relative isolate flex cursor-pointer gap-3 rounded-xl bg-linear-to-r from-transparent to-transparent px-2.5 py-2.5 transition-colors duration-(--motion-fast) ease-standard hover:from-accent has-[[data-row-open]:focus-visible]:ring-2 has-[[data-row-open]:focus-visible]:ring-ring">
            <span className="shrink-0 pt-0.5">{item.system ? <SystemMark /> : item.actor ? <MemberAvatar name={item.actor.name} photo={item.actor.avatarUrl} size={32} /> : <AttentionBuddy agentId={item.agentId} status={item.status} />}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <button type="button" data-row-open onClick={() => onOpen(item)} className="flex min-w-0 cursor-pointer flex-col gap-0.5 text-start outline-none after:absolute after:inset-0 after:rounded-xl">
                    <span className="flex w-full min-w-0 items-baseline gap-1.5 text-xs">
                        <span className="truncate font-medium text-foreground">{item.system?.name ?? item.actor?.name ?? item.agentName}</span>
                        {item.actor && <span className="truncate text-muted-foreground">{t('inbox.inPlace', { place: item.agentName })}</span>}
                        {item.updatedAt && <span className="ms-auto shrink-0 ps-1 text-[11px] text-muted-foreground tabular-nums">{shortRelativeTime(item.updatedAt, locale)}</span>}
                    </span>
                    {item.system ? (
                        <>
                            <span className="line-clamp-2 text-sm font-medium break-words text-foreground">{item.title}</span>
                            {item.message && <span className="line-clamp-2 text-[13px] leading-snug break-words text-muted-foreground">{item.message}</span>}
                        </>
                    ) : (
                        <span className="line-clamp-2 text-sm break-words text-foreground">{item.message ?? statusSentence(item, t)}</span>
                    )}
                </button>
                {Decision && (
                    <div className="pointer-events-none relative z-10 [&_button]:pointer-events-auto">
                        <AnimatedSize>
                            <AnimatePresence initial={false} mode="popLayout">
                                {receipt ? (
                                    <Receipt key="receipt">{receipt}</Receipt>
                                ) : (
                                    <motion.div key="decision" {...MOTION.fade} className="flex flex-wrap gap-1.5 pt-1.5 empty:hidden">
                                        <Decision item={item} onHold={held => holdRef.current(held)} onDecided={text => setAnswered({ version, receipt: text })} onGone={() => settleRef.current()} onOpen={() => onOpen(item)} />
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </AnimatedSize>
                    </div>
                )}
            </div>
            <RowEnd markRead={markRead} label={label} />
        </div>
    )
}) as <T extends InboxEntry>(props: WaitingRowProps<T>) => ReactNode

function Receipt({ children }: { children: ReactNode }) {
    return (
        <motion.p {...MOTION.fade} role="status" className="flex h-7.5 items-center gap-1.5 pt-1.5 text-xs font-medium text-success">
            <GlassStatus tone="success" size="xs" animated />
            <span className="truncate">{children}</span>
        </motion.p>
    )
}

const CHEVRON = 'size-4 text-muted-foreground/50 transition-colors duration-(--motion-fast) ease-standard group-hover:text-foreground'

// The end of the row. A finger has no hover: the action is on show there, a pointer finds it on hover or focus.
// Its place stays taken while it is hidden: the message never wraps differently under the pointer.
function RowEnd({ markRead, label }: { markRead: (() => void) | null; label: string }) {
    if (!markRead) return <ChevronRightIcon aria-hidden className={`${CHEVRON} mt-0.5 shrink-0`} />
    return (
        <span className="relative z-10 flex shrink-0 items-start gap-0.5">
            <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={label}
                title={label}
                onClick={markRead}
                className="text-muted-foreground transition-opacity duration-(--motion-fast) ease-standard hover:text-foreground motion-reduce:transition-none pointer-fine:opacity-0 pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100"
            >
                <CircleCheckIcon className="size-3.5" />
            </Button>
            <ChevronRightIcon aria-hidden className={`${CHEVRON} mt-1 shrink-0`} />
        </span>
    )
}
