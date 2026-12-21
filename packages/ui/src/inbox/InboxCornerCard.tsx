'use client'

import { AnimatePresence, motion, type Transition } from 'motion/react'
import type { ReactNode, RefObject } from 'react'

import { BorderBeam } from '../BorderBeam'
import { CHROME_SIZE } from '../chrome/ChromeSurface'
import { cn } from '../cn'
import { useKitTranslations } from '../locale'
import { AnimatedSize, StepTransition } from '../steps'
import { AnnouncementLine } from './AnnouncementLine'
import { InboxPill, InboxPillContent } from './InboxPill'
import type { AnnouncementProps, CardStep, InboxEntry } from './types'

type InboxCornerCardProps = AnnouncementProps & {
    rootRef: RefObject<HTMLDivElement | null>
    pillRef: RefObject<HTMLButtonElement | null>
    cardId: string
    items: InboxEntry[]
    recapCount: number
    open: boolean
    cardOpen: boolean
    cardMounted: boolean
    onToggle: () => void
    onClose: () => void
    onFolded: () => void
    pulse: number
    reducedMotion: boolean
    pillWidth: number
    morph: Transition
    resizeTransition: Transition | undefined
    step: CardStep
    list: ReactNode
    contentFade: string
    cardClassName: string
    dragging: boolean
    footerAction: ReactNode
}

/**
 * The `pill` trigger, in the board's corner: the pill grows into the card and stays on as its footer. Only
 * the pill takes room in the corner row: the open card is laid over it, so opening never shoves the
 * Getting started pill aside.
 */
export function InboxCornerCard({
    rootRef,
    pillRef,
    cardId,
    items,
    recapCount,
    open,
    cardOpen,
    cardMounted,
    onToggle,
    onClose,
    onFolded,
    pulse,
    reducedMotion,
    pillWidth,
    morph,
    resizeTransition,
    step,
    list,
    contentFade,
    cardClassName,
    dragging,
    footerAction,
    announcement,
    onAnnouncementClick,
    onAnnouncementHoldChange,
}: InboxCornerCardProps) {
    const t = useKitTranslations()
    const fade = reducedMotion ? { duration: 0 } : { duration: 0.18 }
    const folded = { width: pillWidth || 'auto', height: CHROME_SIZE, borderRadius: CHROME_SIZE / 2 }
    return (
        <div ref={rootRef} className="relative">
            <div aria-live="polite" className="absolute bottom-full start-0 pb-2">
                <AnimatePresence>
                    {announcement && !cardOpen && !cardMounted && (
                        <motion.button
                            key={announcement.key}
                            type="button"
                            data-inbox-announcement
                            onClick={onAnnouncementClick}
                            onPointerEnter={() => onAnnouncementHoldChange?.(true)}
                            onPointerLeave={() => onAnnouncementHoldChange?.(false)}
                            onFocus={() => onAnnouncementHoldChange?.(true)}
                            onBlur={() => onAnnouncementHoldChange?.(false)}
                            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.92 }}
                            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.7 }}
                            transition={morph}
                            style={{ transformOrigin: 'bottom left' }}
                            className="relative block w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-card text-start shadow-2xl transition-colors hover:bg-accent sm:w-80"
                        >
                            <AnnouncementLine announcement={announcement} animated={!reducedMotion} />
                        </motion.button>
                    )}
                </AnimatePresence>
            </div>
            <InboxPill ref={pillRef} items={items} recapCount={recapCount} open={open} cardId={cardId} hidden={cardOpen || cardMounted} pulse={pulse} reducedMotion={reducedMotion} onClick={onToggle} />

            <AnimatePresence onExitComplete={onFolded}>
                {cardOpen && (
                    // Folded to the pill's size, the card shows only its footer, which is the pill itself.
                    <motion.div
                        id={cardId}
                        data-inbox-card
                        role="region"
                        aria-label={t('inbox.needsYouRow')}
                        initial={folded}
                        animate={{ width: 'auto', height: 'auto', borderRadius: 14 }}
                        exit={folded}
                        transition={morph}
                        className="absolute bottom-0 start-0 z-10 flex flex-col justify-end overflow-hidden border border-border bg-card shadow-2xl"
                    >
                        <motion.span aria-hidden initial={{ opacity: 1 }} animate={{ opacity: 0 }} exit={{ opacity: 1 }} transition={fade} className="pointer-events-none absolute inset-0 rounded-[inherit]">
                            <BorderBeam pattern="arcs" tone="white" animated={false} glow angle={53} outset={1} className="opacity-30" />
                        </motion.span>
                        <AnimatedSize axis="both" transition={resizeTransition} className="relative shrink-0">
                            <StepTransition stepKey={step.key} direction={step.direction}>
                                {step.showsDetail ? (
                                    <div className={cn('relative', step.detailClassName, contentFade)}>{step.detail}</div>
                                ) : (
                                    <div className={cn('relative flex flex-col', cardClassName, dragging && 'select-none')}>
                                        {list}

                                        <div className="@container/inbox-footer flex h-[calc(var(--chrome-size)-2px)] shrink-0 items-center">
                                            <button type="button" aria-label={t('inbox.close')} onClick={onClose} className={cn('flex h-full min-w-0 flex-1 items-center overflow-hidden ps-[11px] transition-colors hover:bg-accent', footerAction ? 'pe-1' : 'pe-[15px]')}>
                                                <InboxPillContent items={items} recapCount={recapCount} />
                                            </button>
                                            {footerAction && <div className="flex shrink-0 items-center pe-2 ps-1">{footerAction}</div>}
                                        </div>
                                    </div>
                                )}
                            </StepTransition>
                        </AnimatedSize>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}
