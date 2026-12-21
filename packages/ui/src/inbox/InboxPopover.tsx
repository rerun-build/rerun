'use client'

import type { Transition } from 'motion/react'
import type { ReactNode, RefObject } from 'react'

import { cn } from '../cn'
import { Popover, PopoverAnchor, PopoverContent } from '../forms'
import { useKitTranslations } from '../locale'
import { AnimatedSize, StepTransition } from '../steps'
import { InboxMorphRow } from './InboxMorphRow'
import { InboxPillContent, pillLabel } from './InboxPill'
import type { AnnouncementProps, CardStep, InboxEntry } from './types'

type InboxPopoverProps = AnnouncementProps & {
    rootRef: RefObject<HTMLDivElement | null>
    pillRef: RefObject<HTMLButtonElement | null>
    cardId: string
    items: InboxEntry[]
    recapCount: number
    open: boolean
    cardOpen: boolean
    keepOpen: boolean
    onToggle: () => void
    onOpenChange: (open: boolean) => void
    pulse: number
    reducedMotion: boolean
    resizeTransition: Transition | undefined
    step: CardStep
    list: ReactNode
    cardClassName: string
    dragging: boolean
    footerAction: ReactNode
}

/** The `row` trigger: a line of a list's header, the card drops under it as a popover. An arrival stretches the row itself. */
export function InboxPopover({
    rootRef,
    pillRef,
    cardId,
    items,
    recapCount,
    open,
    cardOpen,
    keepOpen,
    onToggle,
    onOpenChange,
    pulse,
    reducedMotion,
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
    const needs = items.filter(item => item.status !== 'done').length + recapCount
    const shown = announcement && !cardOpen ? announcement : null
    return (
        <Popover open={cardOpen} onOpenChange={next => !next && onOpenChange(false)}>
            <PopoverAnchor asChild>
                <div ref={rootRef} className="relative">
                    <InboxMorphRow
                        buttonRef={pillRef}
                        announcement={shown}
                        needs={needs}
                        pulse={pulse}
                        reducedMotion={reducedMotion}
                        active={cardOpen}
                        onClick={shown && onAnnouncementClick ? onAnnouncementClick : onToggle}
                        onHoldChange={onAnnouncementHoldChange}
                        buttonProps={{ 'aria-expanded': open, 'aria-controls': cardId, 'aria-label': pillLabel(items, recapCount, t) }}
                    />
                </div>
            </PopoverAnchor>
            <PopoverContent
                id={cardId}
                aria-label={t('inbox.needsYouRow')}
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
                                            <InboxPillContent items={items} recapCount={recapCount} />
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
