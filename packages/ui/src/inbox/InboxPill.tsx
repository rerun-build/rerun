'use client'

import { motion } from 'motion/react'
import type { ReactNode, Ref } from 'react'

import { ChromePill } from '../chrome/ChromeSurface'
import { cn } from '../cn'
import { BellIcon } from '../icons'
import type { KitTranslator } from '../kit-translator'
import { useKitTranslations } from '../locale'
import { CoworkerFace } from './CoworkerFace'
import type { InboxEntry } from './types'

export const PILL_STACK_SIZE = 3

const doneCountOf = (items: InboxEntry[]) => items.reduce((sum, item) => sum + (item.status === 'done' ? (item.count ?? 1) : 0), 0)

function pillSummary(items: InboxEntry[], t: KitTranslator): string {
    const needs = items.filter(item => item.status !== 'done').length
    const done = doneCountOf(items)
    return [needs > 0 && t('inbox.needsYouCount', { count: needs }), done > 0 && t('inbox.doneCount', { count: done })].filter(Boolean).join(' · ')
}

export const pillLabel = (items: InboxEntry[], t: KitTranslator) => (items.length > 0 ? t('inbox.pillLabel', { summary: pillSummary(items, t) }) : t('inbox.pillLabelEmpty'))

/** The inbox folded in the board's corner. It stays in place, invisible, while the card it grew into is up. */
export function InboxPill({
    ref,
    items,
    open,
    cardId,
    hidden,
    pulse,
    reducedMotion,
    onClick,
}: {
    ref: Ref<HTMLButtonElement>
    items: InboxEntry[]
    open: boolean
    cardId: string
    hidden: boolean
    pulse: number
    reducedMotion: boolean
    onClick: () => void
}) {
    const t = useKitTranslations()
    return (
        <ChromePill ref={ref} start="icon" end="icon" aria-expanded={open} aria-controls={cardId} aria-label={pillLabel(items, t)} onClick={onClick} className={cn(hidden && 'invisible')}>
            {pulse > 0 && !reducedMotion && (
                <motion.span
                    key={pulse}
                    aria-hidden
                    initial={{ opacity: 0.8, scale: 1 }}
                    animate={{ opacity: 0, scale: 1.25 }}
                    transition={{ duration: 0.8, ease: 'easeOut' }}
                    className="pointer-events-none absolute inset-0 rounded-full border border-brand"
                />
            )}
            <InboxPillContent items={items} compact />
        </ChromePill>
    )
}

// `compact` keeps only the bell on a phone, or on a board narrower than 56rem (the `board` container,
// shrunk by the chat column on a wide window): the full summary would crowd the bottom bar.
export function InboxPillContent({ items, compact = false }: { items: InboxEntry[]; compact?: boolean }) {
    const t = useKitTranslations()
    const stack = [...new Set(items.map(item => item.agentId).filter(Boolean))].slice(0, PILL_STACK_SIZE)
    return (
        <span className="relative flex min-w-0 items-center gap-2 text-sm font-medium whitespace-nowrap text-foreground">
            <span className="relative flex">
                <BellIcon className="size-4" />
                {items.length > 0 && <span aria-hidden className="absolute -top-0.5 -end-0.5 size-2 rounded-full bg-destructive ring-2 ring-card" />}
            </span>
            <span className={cn('flex min-w-0 items-center gap-2', compact && 'pe-1 max-sm:hidden @max-4xl/board:hidden')}>
                {stack.length > 0 && (
                    // A narrow footer keeps its words whole before the faces.
                    <span aria-hidden className="flex -space-x-1.5 @max-xs/inbox-footer:hidden">
                        {stack.map(agentId => (
                            <CoworkerFace key={agentId} agentId={agentId} size={20} />
                        ))}
                    </span>
                )}
                {items.length > 0 ? (
                    <PillCounts items={items} />
                ) : (
                    <span className="text-muted-foreground">{t('inbox.noUpdates')}</span>
                )}
            </span>
        </span>
    )
}

function PillCounts({ items }: { items: InboxEntry[] }) {
    const t = useKitTranslations()
    const bold = (chunks: ReactNode) => <span className="font-semibold tabular-nums">{chunks}</span>
    const needs = items.filter(item => item.status !== 'done').length
    const done = doneCountOf(items)
    return (
        <span className="flex items-center gap-1.5">
            {needs > 0 && (
                <span>{t.rich('inbox.needsYouRich', { count: needs, b: bold })}</span>
            )}
            {needs > 0 && done > 0 && <span className="text-muted-foreground">·</span>}
            {done > 0 && (
                <span className="text-success">{t.rich('inbox.doneRich', { count: done, b: bold })}</span>
            )}
        </span>
    )
}
