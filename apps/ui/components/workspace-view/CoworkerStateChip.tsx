'use client'

import { formatNumber } from '@rerun/i18n/format'
import type { CoworkerState } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { StatusDot } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

const MAX_COUNT = 99

// Where it stands, at the start of its line, popping in as that state begins. Asleep, paused or at rest
// it says nothing: the line is enough.
export function CoworkerStateChip({ state, count, locale, large }: { state: CoworkerState; count: number; locale: string; large: boolean }) {
    const t = useTranslations('workspaceView')
    const chip = chipOf(state, count, locale, t)
    return (
        <AnimatePresence initial={false} mode="popLayout">
            {chip && (
                <motion.span key={state} {...MOTION.pop} className={cn('inline-flex shrink-0 items-center gap-1 rounded-md leading-none font-medium', large ? 'h-6 px-2 text-[13px]' : 'h-[18px] px-1.5 text-[11px]', chip.className)}>
                    {chip.content}
                </motion.span>
            )}
        </AnimatePresence>
    )
}

function chipOf(state: CoworkerState, count: number, locale: string, t: ReturnType<typeof useTranslations<'workspaceView'>>): { className: string; content: ReactNode } | null {
    if (state === 'waiting') return { className: 'bg-attention/12 text-attention', content: t('state.waiting') }
    if (state === 'error') return { className: 'bg-destructive/10 text-destructive', content: t('state.error') }
    if (state === 'working')
        return {
            className: 'bg-success/10 text-success',
            content: (
                <>
                    <StatusDot tone="success" pulse className="size-1.5 [&>span]:size-1.5" />
                    {t('line.working')}
                </>
            ),
        }
    if (state === 'done')
        return {
            className: 'bg-foreground/[0.07] text-foreground',
            content: t.rich('state.doneCount', {
                count: count > MAX_COUNT ? `${formatNumber(MAX_COUNT, locale)}+` : formatNumber(count, locale),
                number: chunks => <span className="text-muted-foreground tabular-nums">{chunks}</span>,
            }),
        }
    return null
}
