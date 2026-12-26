'use client'

import { TextShimmer } from '@rerun/ui'
import { useUiDirection } from '@rerun/ui/locale'
import type { BuddyAct } from '@rerun/ui/iso-grid'
import { TRANSITION } from '@rerun/ui/motion'
import { ScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import type { ToolIconProps } from '@/hooks/useToolDisplay'
import { ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ChatFace } from './ChatFace'
import { StepGlyph, type StepStatus } from './StepRow'

export type StepGroupItem = { key: string; iconProps: ToolIconProps; node: ReactNode; status: StepStatus; runningLabel?: string; act?: BuddyAct }

const MAX_STACKED = 4
// The coworker goes to the line under the thread and comes back: the pill slides over its place.
const FACE_IN = { width: 'auto', marginInlineEnd: 0 }
const FACE_OUT = { width: 0, marginInlineEnd: -8 }
const EASE = [0.4, 0, 0.2, 1] as const

// Distinct tools in order of first use, so a new one lands at the end of the stack instead of reshuffling it.
function usedTools(items: StepGroupItem[]): ToolIconProps[] {
    const seen = new Map<unknown, ToolIconProps>()
    for (const item of items) {
        const identity = item.iconProps.src ?? item.iconProps.icon
        if (!seen.has(identity)) seen.set(identity, item.iconProps)
    }
    return [...seen.values()]
}

function ToolStack({ items }: { items: StepGroupItem[] }) {
    const tools = usedTools(items)
    const enterFrom = useUiDirection() === 'rtl' ? -6 : 6
    const shown = tools.slice(-MAX_STACKED)
    const hidden = tools.length - shown.length
    return (
        // The pill shifts whenever the coworker or its activity comes in: the icons, and the one `popLayout`
        // lifts out of the flow, move relative to it and never outside it.
        <motion.span layout layoutRoot layoutDependency={tools.length} className="relative flex shrink-0 items-center">
            <AnimatePresence initial={false} mode="popLayout">
                {shown.map((iconProps, i) => (
                    <motion.span
                        key={hidden + i}
                        layout
                        // Without it, every update of a reply being written measures the whole page again (RER-1389).
                        layoutDependency={tools.length}
                        initial={{ opacity: 0, x: enterFrom }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25, ease: EASE }}
                        className={cn('flex size-5 items-center justify-center rounded-full bg-muted text-muted-foreground ring-2 ring-background', i > 0 && '-ms-1')}
                    >
                        <StepGlyph iconProps={iconProps} className="size-3" />
                    </motion.span>
                ))}
            </AnimatePresence>
            {hidden > 0 && <span className="ms-1 font-mono text-[11px] tabular-nums text-muted-foreground">+{hidden}</span>}
        </motion.span>
    )
}

function Activity({ label }: { label: string }) {
    return (
        <span className="relative flex min-w-0 overflow-hidden">
            <AnimatePresence initial={false} mode="popLayout">
                <motion.span key={label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25, ease: EASE }} className="min-w-0 truncate">
                    <TextShimmer className="block truncate text-sm">{label}</TextShimmer>
                </motion.span>
            </AnimatePresence>
        </span>
    )
}

/**
 * The run of steps between two pieces of text: the coworker and what it is doing while it works,
 * beside a pill with every tool used so far. The pill opens on the full list of steps. Each step says
 * how the coworker is seen doing it (`act`); the group's own `act` is what it does once none runs any more.
 */
export function StepGroup({ items, agentId, act = 'rest' }: { items: StepGroupItem[]; agentId?: string; act?: BuddyAct }) {
    const t = useTranslations('chat.steps')
    const [open, setOpen] = useState(false)
    const running = items.find(item => item.status === 'running')
    const live = !!running
    // `done` is seen only by someone who watched the coworker work: a thread opened afterwards finds it at rest.
    const [sawWork, setSawWork] = useState(false)
    if (!sawWork && (live || !agentId)) setSawWork(true)
    const settledAct = act === 'done' && !sawWork ? 'rest' : act
    const failed = items.filter(item => item.status === 'error').length
    const count = t('count', { count: items.length })

    return (
        <div className="flex w-full flex-col">
            <div className="flex h-8 min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <motion.span initial={false} animate={agentId ? FACE_IN : FACE_OUT} transition={TRANSITION.base} className="flex shrink-0">
                    {agentId && <ChatFace agentId={agentId} act={running ? (running.act ?? 'using') : settledAct} />}
                </motion.span>
                {running?.runningLabel && <Activity label={running.runningLabel} />}
                <button
                    type="button"
                    aria-expanded={open}
                    aria-label={failed > 0 ? t('countWithFailures', { count: items.length, failed }) : count}
                    onClick={() => setOpen(!open)}
                    className="flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/40 pe-2 ps-1 transition-colors hover:bg-muted/70"
                >
                    <ToolStack items={items} />
                    <span className="tabular-nums">{live ? items.length : count}</span>
                    {failed > 0 && <span className="text-destructive">{t('failed', { failed })}</span>}
                    <ChevronRightIcon className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90 rtl:-rotate-90')} />
                </button>
            </div>
            <AnimatePresence initial={false}>
                {open && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: EASE }} className="overflow-hidden">
                        <ScrollFade className="mt-1 max-h-[240px]" fadeSize={32} pinBottom={live}>
                            {items.map(item => (
                                <div key={item.key}>{item.node}</div>
                            ))}
                        </ScrollFade>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}
