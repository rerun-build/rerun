'use client'

import { AnimatePresence, motion, type Transition } from 'motion/react'
import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '../cn'
import { Popover, PopoverAnchor, PopoverContent } from '../forms'
import { InboxIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { AnimatedSize, StepTransition } from '../steps'
import { AnnouncementLine } from './AnnouncementLine'
import { InboxPillContent, pillLabel } from './InboxPill'
import type { AnnouncementProps, CardStep, InboxEntry } from './types'

type InboxPopoverProps = AnnouncementProps & {
    rootRef: RefObject<HTMLDivElement | null>
    pillRef: RefObject<HTMLButtonElement | null>
    dropLayerRef: RefObject<HTMLDivElement | null>
    cardId: string
    items: InboxEntry[]
    open: boolean
    cardOpen: boolean
    keepOpen: boolean
    onToggle: () => void
    onOpenChange: (open: boolean) => void
    pulse: number
    reducedMotion: boolean
    morph: Transition
    resizeTransition: Transition | undefined
    step: CardStep
    list: ReactNode
    cardClassName: string
    dragging: boolean
    footerAction: ReactNode
}

/** The `row` trigger: a line of a list's header, the card drops under it as a popover. */
export function InboxPopover({
    rootRef,
    pillRef,
    dropLayerRef,
    cardId,
    items,
    open,
    cardOpen,
    keepOpen,
    onToggle,
    onOpenChange,
    pulse,
    reducedMotion,
    morph,
    resizeTransition,
    step,
    list,
    cardClassName,
    dragging,
    footerAction,
    announcement,
    onAnnouncementClick,
    onAnnouncementHoldChange,
}: InboxPopoverProps) {
    const t = useKitTranslations()
    const dropAnchor = useDropAnchor(rootRef, !cardOpen, cardOpen)
    const needs = items.filter(item => item.status !== 'done').length
    const dropped = reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }
    return (
        <Popover open={cardOpen} onOpenChange={next => !next && onOpenChange(false)}>
            <PopoverAnchor asChild>
                <div ref={rootRef} className="relative">
                    <button
                        ref={pillRef}
                        type="button"
                        aria-expanded={open}
                        aria-controls={cardId}
                        aria-label={pillLabel(items, t)}
                        onClick={onToggle}
                        className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground', cardOpen && 'bg-accent text-foreground')}
                    >
                        <InboxIcon className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-start">{t('inbox.needsYouRow')}</span>
                        {needs > 0 && (
                            <span className="relative flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-white tabular-nums">
                                {pulse > 0 && !reducedMotion && (
                                    <motion.span
                                        key={pulse}
                                        aria-hidden
                                        initial={{ opacity: 0.8, scale: 1 }}
                                        animate={{ opacity: 0, scale: 1.8 }}
                                        transition={{ duration: 0.8, ease: 'easeOut' }}
                                        className="pointer-events-none absolute inset-0 rounded-full border border-destructive"
                                    />
                                )}
                                {needs}
                            </span>
                        )}
                    </button>

                    {/* Out of the list's column: the announcement is wider than it and a parent clips its overflow. */}
                    {dropAnchor &&
                        createPortal(
                            <div ref={dropLayerRef} style={{ top: dropAnchor.top, left: dropAnchor.left }} className="fixed z-40">
                                <div aria-live="polite" className="absolute top-0 start-0 pt-1">
                                    <AnimatePresence>
                                        {announcement && !cardOpen && (
                                            <motion.button
                                                key={announcement.key}
                                                type="button"
                                                onClick={onAnnouncementClick}
                                                onPointerEnter={() => onAnnouncementHoldChange?.(true)}
                                                onPointerLeave={() => onAnnouncementHoldChange?.(false)}
                                                onFocus={() => onAnnouncementHoldChange?.(true)}
                                                onBlur={() => onAnnouncementHoldChange?.(false)}
                                                initial={dropped}
                                                animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                                                exit={dropped}
                                                transition={morph}
                                                style={{ transformOrigin: 'top left' }}
                                                className={cn('relative block overflow-hidden rounded-xl border border-border bg-card text-start shadow-2xl transition-colors hover:bg-accent', cardClassName)}
                                            >
                                                <AnnouncementLine announcement={announcement} animated={!reducedMotion} />
                                            </motion.button>
                                        )}
                                    </AnimatePresence>
                                </div>
                            </div>,
                            document.body
                        )}
                </div>
            </PopoverAnchor>
            <PopoverContent
                id={cardId}
                aria-label={t('inbox.title')}
                align="start"
                className="w-auto gap-0 overflow-hidden p-0"
                onOpenAutoFocus={event => event.preventDefault()}
                // The focus stays on the row: a Tab that leaves it must not close the card, only a click outside or Escape does.
                onFocusOutside={event => event.preventDefault()}
                onInteractOutside={event => {
                    if (keepOpen || rootRef.current?.contains(event.target as Node)) event.preventDefault()
                }}
                onEscapeKeyDown={event => keepOpen && event.preventDefault()}
            >
                <AnimatedSize axis="both" transition={resizeTransition}>
                    <StepTransition stepKey={step.key} direction={step.direction}>
                        {step.showsDetail ? (
                            <div className={cn('relative', step.detailClassName)}>{step.detail}</div>
                        ) : (
                            <div className={cn('relative flex flex-col', cardClassName, dragging && 'select-none')}>
                                {list}
                                {footerAction && (
                                    <div className="@container/inbox-footer flex h-[calc(var(--chrome-size)-2px)] shrink-0 items-center border-t border-border">
                                        <button type="button" aria-label={t('inbox.close')} onClick={() => onOpenChange(false)} className="flex h-full min-w-0 flex-1 items-center overflow-hidden ps-[11px] transition-colors hover:bg-accent">
                                            <InboxPillContent items={items} />
                                        </button>
                                        <div className="flex shrink-0 items-center pe-2 ps-1">{footerAction}</div>
                                    </div>
                                )}
                            </div>
                        )}
                    </StepTransition>
                </AnimatedSize>
            </PopoverContent>
        </Popover>
    )
}

// Where the row's card drops from, in viewport coordinates: the bottom-left corner of the row.
function useDropAnchor(anchorRef: RefObject<HTMLElement | null>, active: boolean, remeasureKey: unknown) {
    const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null)
    useLayoutEffect(() => {
        if (!active) return
        const measure = () => {
            const rect = anchorRef.current?.getBoundingClientRect()
            if (rect) setAnchor(current => (current?.top === rect.bottom && current.left === rect.left ? current : { top: rect.bottom, left: rect.left }))
        }
        measure()
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
    }, [anchorRef, active, remeasureKey])
    return active ? anchor : null
}
