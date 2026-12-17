'use client'

import { ChromePill } from '@rerun/ui/chrome'
import { motion } from 'motion/react'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

import { GettingStartedDone, GettingStartedHeader, GettingStartedList, GettingStartedProgressMark, type OnGettingStartedStep, type OnSkipGettingStartedStep } from '@/components/foreman/getting-started/GettingStartedPanel'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { doneCount, stepsOf, type GettingStartedState } from '@/lib/onboarding/getting-started'

type GettingStartedPopoverProps = GettingStartedState & {
    open: boolean
    onOpenChange: (open: boolean) => void
    onStep: OnGettingStartedStep
    onSkip: OnSkipGettingStartedStep
    onHide: () => void
    /** Bumped each time a step lands live: the pill sends out one ring to say so. */
    pulse?: number
    /** The board's corner shows a pill with the count; the sidebar's foot, an icon beside help and settings. */
    trigger?: 'pill' | 'icon'
}

const HOVER_CLOSE_DELAY_MS = 150

/**
 * Board furniture, in the corner and in the workspace pill's material: the checklist belongs to the
 * workspace, not to the Foreman it hands every step to. A mouse opens it by hovering, a finger by tapping.
 */
export function GettingStartedPopover({ progress, rewards, open, onOpenChange, onStep, onSkip, onHide, pulse = 0, trigger = 'pill' }: GettingStartedPopoverProps) {
    const t = useTranslations('foreman.gettingStarted')
    const reducedMotion = usePrefersReducedMotion()
    const done = doneCount(progress)
    const total = stepsOf(progress).length
    const complete = done === total

    const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const openedByHover = useRef(false)
    const cancelClose = () => {
        if (closeTimer.current) clearTimeout(closeTimer.current)
        closeTimer.current = null
    }
    useEffect(() => cancelClose, [])
    useEffect(() => {
        if (!open) openedByHover.current = false
    }, [open])
    const openOnHover = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') return
        cancelClose()
        if (open) return
        openedByHover.current = true
        onOpenChange(true)
    }
    // The click that follows a hover would toggle the list shut right as it appeared.
    const keepHoverOpen = (event: MouseEvent) => {
        if (!openedByHover.current) return
        openedByHover.current = false
        event.preventDefault()
    }
    // The gap between the pill and the panel is crossed on the way in, so leaving one only closes
    // once the pointer has not landed on the other.
    const closeOnLeave = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') return
        cancelClose()
        closeTimer.current = setTimeout(() => {
            openedByHover.current = false
            onOpenChange(false)
        }, HOVER_CLOSE_DELAY_MS)
    }

    const label = t('pillLabel', { done, total })
    const pulseRing = pulse > 0 && !reducedMotion && (
        <motion.span
            key={pulse}
            aria-hidden
            initial={{ opacity: 0.8, scale: 1 }}
            animate={{ opacity: 0, scale: 1.25 }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
            className="pointer-events-none absolute inset-0 rounded-full border border-brand"
        />
    )

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>
                {trigger === 'icon' ? (
                    <Button variant="ghost" size="icon-sm" aria-label={label} onPointerEnter={openOnHover} onPointerLeave={closeOnLeave} onClick={keepHoverOpen} className="relative">
                        {pulseRing}
                        <GettingStartedProgressMark progress={progress} className="relative size-4 text-foreground" />
                    </Button>
                ) : (
                    <ChromePill start="gauge" beamTone="brand" beamAnimated={!complete} aria-label={label} onPointerEnter={openOnHover} onPointerLeave={closeOnLeave} onClick={keepHoverOpen}>
                        {pulseRing}
                        <GettingStartedProgressMark progress={progress} className="relative" />
                        <span className="relative tabular-nums">
                            {done}/{total}
                        </span>
                    </ChromePill>
                )}
            </PopoverTrigger>
            <PopoverContent
                side="top"
                align="start"
                sideOffset={8}
                collisionPadding={8}
                onPointerEnter={openOnHover}
                onPointerLeave={closeOnLeave}
                onOpenAutoFocus={event => event.preventDefault()}
                // Five steps are taller than a phone leaves under the pill: the steps scroll inside the room Radix
                // measures, under a header that stays.
                className="max-h-(--radix-popover-content-available-height) w-[min(20rem,calc(100vw-1rem))] gap-3"
            >
                <GettingStartedHeader progress={progress} onHide={onHide} className="shrink-0" />
                <ScrollFade className="min-h-0 flex-1">
                    <GettingStartedList progress={progress} rewards={rewards} onStep={onStep} onSkip={onSkip} />
                    <GettingStartedDone progress={progress} className="mt-3" />
                </ScrollFade>
            </PopoverContent>
        </Popover>
    )
}
