'use client'

import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { CoworkerDockCoworker, CoworkerDockEdge } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'

import { CountPip } from '@/components/ui/count-pip'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { DockAdd, DockBuddy, DockGrip, DockInbox, pendingTotal, type DockProps } from './DockParts'

const SURFACE = 'border bg-popover/95 text-popover-foreground shadow-xl backdrop-blur'

const waits = (coworker: CoworkerDockCoworker) => coworker.pending > 0

// Folded, the dock is a tab on the edge: the total of what waits, and a click to unfold it.
function FoldedTab({ coworkers, edge, onToggleCollapsed }: Pick<DockProps, 'coworkers' | 'edge' | 'onToggleCollapsed'>) {
    const t = useTranslations('desktopShell.coworkerDock')
    const total = pendingTotal(coworkers)
    const Chevron = edge === 'right' ? ChevronLeftIcon : ChevronRightIcon
    return (
        <button type="button" onClick={onToggleCollapsed} aria-label={t('show')} className={cn('flex w-6 flex-col items-center gap-1.5 py-3 text-muted-foreground hover:text-foreground', SURFACE, edge === 'right' ? 'rounded-l-xl border-r-0' : 'rounded-r-xl border-l-0')}>
            {total > 0 ? <CountPip count={total} className="ring-0" /> : <span className="size-1.5 rounded-full bg-muted-foreground/40" />}
            <Chevron className="size-3.5" />
        </button>
    )
}

type BuddyListProps = Pick<DockProps, 'coworkers' | 'edge' | 'onOpen' | 'onMenu' | 'onReorder' | 'onDraggingChange'> & { activeId?: string | null }

// Up and down only: the rail is one buddy wide.
function SortableBuddy({ coworker, edge, active, onOpen, onMenu }: { coworker: CoworkerDockCoworker; edge: CoworkerDockEdge; active: boolean } & Pick<DockProps, 'onOpen' | 'onMenu'>) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: coworker.id, attributes: { role: 'group' } })
    return (
        <div ref={setNodeRef} style={{ transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition }} {...attributes} {...listeners} className={cn('relative touch-none outline-none', isDragging && 'z-10 cursor-grabbing opacity-80')}>
            <DockBuddy coworker={coworker} edge={edge} active={active} onOpen={onOpen} onMenu={onMenu} />
        </div>
    )
}

// A click still opens the coworker: the drag starts once the pointer has moved a few pixels.
function SortableBuddies({ coworkers, edge, activeId, onOpen, onMenu, onReorder, onDraggingChange }: BuddyListProps & Required<Pick<DockProps, 'onReorder'>>) {
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
    // The same id on the server and in the browser: dnd-kit counts its own otherwise, and they differ.
    const id = useId()
    const ids = coworkers.map(coworker => coworker.id)
    const end = ({ active, over }: DragEndEvent) => {
        onDraggingChange?.(false)
        if (!over || active.id === over.id) return
        onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
    }
    return (
        <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragStart={() => onDraggingChange?.(true)} onDragEnd={end} onDragCancel={() => onDraggingChange?.(false)}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                {coworkers.map(coworker => (
                    <SortableBuddy key={coworker.id} coworker={coworker} edge={edge} active={activeId === coworker.id} onOpen={onOpen} onMenu={onMenu} />
                ))}
            </SortableContext>
        </DndContext>
    )
}

function BuddyList(props: BuddyListProps) {
    const { coworkers, edge, activeId, onOpen, onMenu, onReorder } = props
    if (onReorder) return <SortableBuddies {...props} onReorder={onReorder} />
    return coworkers.map(coworker => <DockBuddy key={coworker.id} coworker={coworker} edge={edge} active={activeId === coworker.id} onOpen={onOpen} onMenu={onMenu} />)
}

const Divider = () => <span className="my-0.5 h-px w-6 shrink-0 bg-border" />

type Hidden = { above: string[]; below: string[] }

// Which coworkers that wait are out of the visible part of the list, above it and below it.
// `order` changes when the list moves without a scroll (a drag, a coworker added or hidden): measure again.
function useHiddenWaiting(scroller: HTMLDivElement | null, waitingIds: readonly string[], order: string): Hidden {
    const [hidden, setHidden] = useState<Hidden>({ above: [], below: [] })
    const key = waitingIds.join(' ')
    const measure = useCallback(() => {
        if (!scroller) return
        const view = scroller.getBoundingClientRect()
        const above: string[] = []
        const below: string[] = []
        for (const id of key ? key.split(' ') : []) {
            const element = scroller.querySelector(`[data-coworker="${CSS.escape(id)}"]`)
            if (!element) continue
            const box = element.getBoundingClientRect()
            const middle = box.top + box.height / 2
            if (middle < view.top + 8) above.push(id)
            else if (middle > view.bottom - 8) below.push(id)
        }
        setHidden(previous => (previous.above.join() === above.join() && previous.below.join() === below.join() ? previous : { above, below }))
    }, [scroller, key])
    useLayoutEffect(() => {
        if (!scroller) return
        // Its first call comes as soon as it observes: observing again after a new order measures it.
        const observer = new ResizeObserver(measure)
        observer.observe(scroller)
        scroller.addEventListener('scroll', measure, { passive: true })
        return () => {
            observer.disconnect()
            scroller.removeEventListener('scroll', measure)
        }
    }, [scroller, measure, order])
    return hidden
}

// The same counter as on a coworker, with a small chevron on the side the list continues.
function EdgeMarker({ side, ids, edge, scroller }: { side: 'top' | 'bottom'; ids: string[]; edge: CoworkerDockEdge; scroller: HTMLDivElement | null }) {
    const t = useTranslations('desktopShell.coworkerDock')
    const Chevron = side === 'top' ? ChevronUpIcon : ChevronDownIcon
    const label = t(side === 'top' ? 'waitingAbove' : 'waitingBelow', { count: ids.length })
    // The nearest one first: the last above, the first below.
    const nearest = side === 'top' ? ids.at(-1) : ids[0]
    // Only the rail scrolls, never the page around it.
    const reveal = () => {
        const target = scroller?.querySelector(`[data-coworker="${CSS.escape(nearest ?? '')}"]`)
        if (!scroller || !target) return
        const view = scroller.getBoundingClientRect()
        const box = target.getBoundingClientRect()
        scroller.scrollBy({ top: box.top + box.height / 2 - (view.top + view.height / 2), behavior: 'smooth' })
    }
    return (
        <AnimatePresence>
            {ids.length > 0 && (
                <motion.div initial={{ opacity: 0, y: side === 'top' ? -6 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: side === 'top' ? -6 : 6 }} className={cn('pointer-events-none absolute inset-x-0 z-10 flex justify-center', side === 'top' ? 'top-0.5' : 'bottom-0.5')}>
                    <TooltipLabeled side={edge === 'right' ? 'left' : 'right'} label={label}>
                        <button type="button" onClick={reveal} aria-label={label} className="pointer-events-auto rounded-full transition-transform focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-95">
                            <span className={cn('flex items-center gap-px rounded-full bg-popover px-1 py-0.5 text-muted-foreground hover:text-foreground', side === 'top' ? 'flex-col' : 'flex-col-reverse')}>
                                <Chevron className="size-3" />
                                <CountPip count={ids.length} />
                            </span>
                        </button>
                    </TooltipLabeled>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

// The order does not move: a marker on the end of the list says who waits out of sight, and scrolls to them.
function Buddies(props: BuddyListProps) {
    const scrollRef = useRef<HTMLDivElement | null>(null)
    const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
    useLayoutEffect(() => setScroller(scrollRef.current), [])
    const hidden = useHiddenWaiting(
        scroller,
        props.coworkers.filter(waits).map(coworker => coworker.id),
        props.coworkers.map(coworker => coworker.id).join(' ')
    )
    return (
        <div className="relative flex min-h-0 flex-col">
            <ScrollFade fadeSize={28} scrollRef={scrollRef} className="min-h-0 overscroll-contain [scrollbar-width:none]">
                <div className="flex flex-col items-center gap-0.5">
                    <BuddyList {...props} />
                </div>
            </ScrollFade>
            <EdgeMarker side="top" ids={hidden.above} edge={props.edge} scroller={scroller} />
            <EdgeMarker side="bottom" ids={hidden.below} edge={props.edge} scroller={scroller} />
        </div>
    )
}

/** One rail glued to the edge, a buddy per coworker, the "+" at the bottom. */
export function RailDock({ coworkers, edge, collapsed, createBlockedReason, onOpen, onMenu, onReorder, onDraggingChange, onCreate, onToggleCollapsed, onGrab, inbox }: DockProps) {
    if (collapsed) return <FoldedTab coworkers={coworkers} edge={edge} onToggleCollapsed={onToggleCollapsed} />
    return (
        <div className={cn('flex max-h-full min-h-0 flex-col items-center gap-1 px-1 pt-1 pb-1.5', SURFACE, edge === 'right' ? 'rounded-l-2xl border-r-0' : 'rounded-r-2xl border-l-0')}>
            <DockGrip onGrab={onGrab} onToggleCollapsed={onToggleCollapsed} />
            {inbox && (
                <>
                    <DockInbox edge={edge} total={pendingTotal(coworkers)} active={inbox.active === 'all'} onOpen={inbox.onOpen} />
                    <Divider />
                </>
            )}
            <Buddies coworkers={coworkers} edge={edge} activeId={inbox?.active} onOpen={onOpen} onMenu={onMenu} onReorder={onReorder} onDraggingChange={onDraggingChange} />
            <Divider />
            <DockAdd edge={edge} blockedReason={createBlockedReason} onCreate={onCreate} />
        </div>
    )
}
