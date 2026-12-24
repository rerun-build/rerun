'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { Ref } from 'react'

import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'
import { InboxIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { MOTION } from '../motion'
import { TRANSITION } from '../motion/tokens'
import { AnimatedSize } from '../steps'
import { AnnouncementLine } from './AnnouncementLine'
import { ATTENTION_STATUS_META } from './attention'
import type { InboxAnnouncement } from './types'

// How far the card spills past the row on each side once it has grown: the row's line stays where it
// was, only the frame moves out around it.
const SPILL = 6

type InboxMorphRowProps = {
    buttonRef: Ref<HTMLButtonElement>
    /** The arrival the row opens on, or null while it is the plain « Needs you » row. */
    announcement: InboxAnnouncement | null
    reducedMotion: boolean
    /** What still waits for the person, the count at the row's end. */
    needs: number
    /** Bumped each time a new item lands: the count sends out one ring to say so. */
    pulse: number
    active: boolean
    onClick: () => void
    onHoldChange?: (held: boolean) => void
    buttonProps: { 'aria-expanded': boolean; 'aria-controls': string; 'aria-label': string }
}

/**
 * The « Needs you » row that stretches to show what just arrived: its own line stays as it is on top,
 * the frame grows into a card over the list with the arrival under that line, then shrinks back.
 */
export function InboxMorphRow({ buttonRef, announcement, needs, pulse, reducedMotion, active, onClick, onHoldChange, buttonProps }: InboxMorphRowProps) {
    const t = useKitTranslations()
    const expanded = announcement !== null
    const spill = expanded ? SPILL : 0
    // The beam rings the whole card, on its border and with its radius, not only the arrival inside it.
    const beamTone = announcement?.loud && announcement.bundled <= 1 ? (ATTENTION_STATUS_META[announcement.item.status] ?? ATTENTION_STATUS_META.waiting_human).beam : null

    return (
        // The slot keeps the row's height: the card grows over what follows, the list never moves.
        <div className="relative h-8">
            <motion.button
                ref={buttonRef}
                type="button"
                {...buttonProps}
                data-glide-row={expanded || active ? undefined : ''}
                onClick={onClick}
                onPointerEnter={() => onHoldChange?.(true)}
                onPointerLeave={() => onHoldChange?.(false)}
                onFocus={() => onHoldChange?.(true)}
                onBlur={() => onHoldChange?.(false)}
                initial={false}
                animate={{ top: -spill, left: -spill, right: -spill }}
                transition={TRANSITION.base}
                className={cn(
                    'absolute z-30 block border text-start text-sm transition-[background-color,border-color,box-shadow,border-radius] duration-(--motion-base) ease-standard',
                    // Opaque even folded, on the sidebar's own colour: the card's fill never fades in over the rows under it.
                    // Under the pointer it lets the list's highlight show through.
                    expanded ? 'rounded-xl border-border bg-card text-foreground shadow-lg' : 'rounded-md border-transparent bg-sidebar text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-transparent',
                    active && !expanded && 'bg-accent text-foreground hover:bg-accent focus-visible:bg-accent'
                )}
            >
                <AnimatePresence initial={false}>
                    {beamTone && (
                        <motion.span key="beam" {...MOTION.fade} aria-hidden style={{ borderRadius: 'inherit' }} className="pointer-events-none absolute inset-0">
                            <BorderBeam pattern="arcs" tone={beamTone} animated={!reducedMotion} glow width={1} duration={4} outset={1} />
                        </motion.span>
                    )}
                </AnimatePresence>
                <AnimatedSize transition={TRANSITION.base}>
                    <motion.div initial={false} animate={{ padding: spill }} transition={TRANSITION.base}>
                        <div className="flex h-8 items-center gap-2 px-2">
                            <InboxIcon className="size-4 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{t('inbox.needsYouRow')}</span>
                            {needs > 0 && (
                                <span className="relative flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-destructive/12 px-1.5 text-[11px] font-semibold text-destructive tabular-nums">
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
                        </div>
                        <AnimatePresence initial={false}>
                            {announcement && (
                                <motion.div key="detail" {...MOTION.collapse} aria-live="polite" className="overflow-hidden">
                                    <AnimatePresence mode="popLayout" initial={false}>
                                        <motion.div key={announcement.key} {...MOTION.fade} className="-mx-0.5">
                                            <AnnouncementLine announcement={{ ...announcement, loud: false }} animated={!reducedMotion} wrap />
                                        </motion.div>
                                    </AnimatePresence>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </motion.div>
                </AnimatedSize>
            </motion.button>
        </div>
    )
}
