'use client'

import NumberFlow from '@number-flow/react'
import { MOTION, useAppReducedMotion } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useRef, useState, type ReactNode } from 'react'

import { DAY_MS, isFinishedSessionStatus, type SessionHistoryEntry } from '@rerun/contracts'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ArchiveIcon, ChevronDownIcon, Trash2Icon, XIcon } from '@/lib/icons'

export const CLEANUP_AGES = [7, 30, 90] as const
export type CleanupAge = (typeof CLEANUP_AGES)[number]
export type AgeCounts = Record<CleanupAge, number>

// A thread whose run ended for good: the list may still see it working before its status comes back.
function isFinishedThread(entry: SessionHistoryEntry, runningIds: ReadonlySet<string>) {
    return isFinishedSessionStatus(entry.status) && !(entry.id && runningIds.has(entry.id))
}

export function finishedOlderThan(entries: SessionHistoryEntry[], days: CleanupAge, runningIds: ReadonlySet<string>, now = Date.now()) {
    return entries.filter(entry => isFinishedThread(entry, runningIds) && now - Date.parse(entry.updatedAt) > days * DAY_MS)
}

/**
 * Which threads of a list are ticked. The list is in selection as long as one is: the periods show
 * and the bar of actions rises. Shift extends from the last one ticked through the list in its order.
 */
export function useThreadSelection() {
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
    const [age, setAge] = useState<CleanupAge | null>(null)
    const anchor = useRef<string | null>(null)

    const toggle = (id: string, { range = false, order = [] as string[] } = {}) => {
        setAge(null)
        // Read before the update runs: by then the anchor is already this row.
        const from = anchor.current ? order.indexOf(anchor.current) : -1
        const to = order.indexOf(id)
        setSelected(current => {
            const next = new Set(current)
            if (range && from >= 0 && to >= 0) {
                for (const between of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(between)
            } else if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
        anchor.current = id
    }
    const pick = (ids: string[], by: CleanupAge | null = null) => {
        setAge(by)
        setSelected(new Set(ids))
    }
    const clear = () => {
        setSelected(new Set())
        setAge(null)
        anchor.current = null
    }

    return { selecting: selected.size > 0, selected, age, toggle, pick, clear }
}

// The box at the start of every row, inside the row's own surface.
export function RowCheck({ checked, title, onToggle }: { checked: boolean; title: string; onToggle: (range: boolean) => void }) {
    const t = useTranslations('agent.agentChatsList.selection')
    return (
        <Checkbox
            size="sm"
            checked={checked}
            aria-label={t('selectFor', { title })}
            onClick={event => {
                event.preventDefault()
                onToggle(event.shiftKey)
            }}
        />
    )
}

export type PeriodsProps = { count: number; total: number; counts: AgeCounts; age: CleanupAge | null; onAge: (days: CleanupAge) => void; onToggleAll: () => void }

/** Ticks the finished threads with no message for longer than the period chosen, each period with how many it takes. */
function PeriodMenu({ counts, age, onAge }: Pick<PeriodsProps, 'counts' | 'age' | 'onAge'>) {
    const t = useTranslations('agent.agentChatsList.selection')
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" className="ms-auto shrink-0 text-muted-foreground">
                    {age ? t(`olderThan.${age}`) : t('olderThan.trigger')}
                    <ChevronDownIcon className="size-3" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-40">
                {CLEANUP_AGES.map(days => (
                    <DropdownMenuItem key={days} disabled={counts[days] === 0} onSelect={() => onAge(days)}>
                        {t(`periods.${days}`)}
                        <Badge size="xs" tone="neutral" glow={false} className="ms-auto tabular-nums">
                            {counts[days]}
                        </Badge>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// The box that ticks every thread shown, on the column of the rows' boxes, and the period on the right.
function PeriodsRow({ count, total, counts, age, onAge, onToggleAll }: PeriodsProps) {
    const t = useTranslations('agent.agentChatsList.selection')
    const all = total > 0 && count === total
    return (
        <div className="flex min-w-0 items-center gap-2.5 py-1.5 ps-2.5 pe-1">
            <Checkbox size="sm" checked={all ? true : count > 0 ? 'indeterminate' : false} onCheckedChange={onToggleAll} aria-label={t('all')} />
            <PeriodMenu counts={counts} age={age} onAge={onAge} />
        </div>
    )
}

/** The box and the period open on top of the list while threads are ticked, and stay there as it scrolls. */
export function SelectionPeriods({ show, ...periods }: PeriodsProps & { show: boolean }) {
    return (
        <AnimatePresence initial={false}>
            {show && (
                <motion.div {...MOTION.collapse} className="sticky top-0 z-10 overflow-hidden bg-popover">
                    <PeriodsRow {...periods} />
                </motion.div>
            )}
        </AnimatePresence>
    )
}

/** Delete, held behind a confirmation that says how many go. */
function DeleteSelected({ count, onDelete, deleteLockedReason }: { count: number; onDelete: () => void; deleteLockedReason?: string }) {
    const t = useTranslations('agent.agentChatsList.selection')
    return (
        <ConfirmDialog title={t('deleteConfirm.title', { count })} description={t('deleteConfirm.description')} confirmLabel={t('deleteConfirm.confirm')} onConfirm={onDelete}>
            <Button aria-label={t('delete')} variant="ghost" size="icon-xs" disabled={!!deleteLockedReason} className="shrink-0 rounded-full text-destructive hover:text-destructive">
                <Trash2Icon className="size-3.5" />
            </Button>
        </ConfirmDialog>
    )
}

type BarProps = { count: number; onArchive: () => void; onDelete: () => void; onClear: () => void; deleteLockedReason?: string }

/** The pill that rises at the bottom of the list once a thread is ticked, where the toast of an archive shows. */
export function SelectionBar({ count, onArchive, onDelete, onClear, deleteLockedReason }: BarProps) {
    const t = useTranslations('agent.agentChatsList.selection')
    const locale = useLocale()
    const still = useAppReducedMotion()
    return (
        <motion.div {...MOTION.rise} className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
            <div role="toolbar" aria-label={t('count', { count })} className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-border bg-popover p-1 shadow-lg">
                <Button aria-label={t('clear')} variant="ghost" size="icon-xs" className="shrink-0 rounded-full text-muted-foreground" onClick={onClear}>
                    <XIcon className="size-3" />
                </Button>
                <span className="min-w-0 truncate px-1 text-xs font-medium tabular-nums">{t.rich('countRich', { count, n: () => <NumberFlow value={count} locales={locale} animated={!still} /> })}</span>
                <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
                <Button variant="ghost" size="xs" className="rounded-full" onClick={onArchive}>
                    <ArchiveIcon className="size-3.5" />
                    {t('archive')}
                </Button>
                <DeleteSelected count={count} onDelete={onDelete} deleteLockedReason={deleteLockedReason} />
            </div>
        </motion.div>
    )
}

export function SelectionBarSlot({ show, children }: { show: boolean; children: ReactNode }) {
    return <AnimatePresence initial={false}>{show && children}</AnimatePresence>
}
