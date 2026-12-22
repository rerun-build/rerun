'use client'

import type { PointerEvent, ReactNode } from 'react'

import { cn } from '../cn'
import { PanelLeftCloseIcon, PanelRightCloseIcon, XIcon } from '../icons'
import { Button } from '../primitives'
import { TooltipDisabledReason, TooltipLabeled } from '../primitives/tooltip'
import { HEADER_ORB_SIZE } from './constants'
import { Orb, type OrbActivity } from './Orb'
import { useKitTranslations } from '../locale'

// The veil extends below the bar and fades out: a sharp cut would turn back into a bar.
const VEIL_MASK = 'linear-gradient(to bottom, black 55%, transparent)'

export type ForemanAnchor = 'dock-left' | 'dock-right' | 'float'

const CLOSE_ICONS = { 'dock-left': PanelLeftCloseIcon, 'dock-right': PanelRightCloseIcon, float: XIcon } as const

export type ForemanHeaderBarProps = {
    anchor: ForemanAnchor
    orbState: OrbActivity
    /** Freezes the orb while the column is collapsed: it is mounted long before anyone opens it. */
    orbPaused?: boolean
    onClose: () => void
    /** The onboarding funnel lives in the column: while it lasts, the column does not close. */
    closeDisabledReason?: string
    /** Below `md`, when a large orb already fills the sheet just underneath. */
    orbHiddenOnSheet?: boolean
    /** Docked on the app gutter (`bg-frame`), where the dark panel is transparent. */
    onGutter?: boolean
    actions?: ReactNode
    tabs?: ReactNode
    /** Without it, the bar is not a handle: no grab cursor, no sheet grabber. */
    onDragPointerDown?: (event: PointerEvent<HTMLElement>) => void
    onToggleSheetDetent?: () => void
}

/**
 * Laid over the stack, on a blurred veil that fades out downwards rather than an opaque bar: old
 * messages keep dissolving underneath, while the controls stand out.
 */
export function ForemanHeaderBar({ anchor, orbState, orbPaused = false, onClose, closeDisabledReason, orbHiddenOnSheet = false, onGutter = false, actions, tabs, onDragPointerDown, onToggleSheetDetent }: ForemanHeaderBarProps) {
    const t = useKitTranslations()
    const draggable = Boolean(onDragPointerDown)

    return (
        <div onPointerDown={onDragPointerDown} className={cn('absolute inset-x-0 top-0 z-20 flex flex-col', draggable && 'touch-none md:cursor-grab')}>
            <div
                aria-hidden
                className={cn(
                    'pointer-events-none absolute inset-x-0 top-0 -bottom-6 -z-10 bg-background/70 backdrop-blur-md',
                    // Docked in dark mode, the panel is transparent over the gutter: a page-coloured veil would read as a band there.
                    anchor !== 'float' && onGutter && 'dark:md:bg-frame/70'
                )}
                style={{ maskImage: VEIL_MASK, WebkitMaskImage: VEIL_MASK }}
            />
            {draggable && <div aria-hidden className="pointer-events-none absolute top-1 left-1/2 hidden h-1 w-8 -translate-x-1/2 rounded-full bg-muted-foreground/25 md:block" />}
            {onToggleSheetDetent && (
                <button
                    type="button"
                    data-sheet-grabber
                    aria-label={t('foreman.header.resize')}
                    onClick={onToggleSheetDetent}
                    className="absolute top-0 left-1/2 flex h-5 w-12 -translate-x-1/2 justify-center pt-1 outline-none focus-visible:[&>span]:bg-ring md:hidden"
                >
                    <span className="h-1 w-8 rounded-full bg-muted-foreground/25" />
                </button>
            )}
            <div className="flex min-h-11 items-center justify-between px-3 py-2">
                <div className="flex items-center gap-3">
                    <ForemanCloseButton anchor={anchor} onClose={onClose} closeDisabledReason={closeDisabledReason} />
                    {/* The deployed orb. It is not the target that closes the chat (the button next to it
                        and Escape are the only two exits, outside the funnel), so it stays decorative and
                        out of the tab order. */}
                    <div className={cn(orbHiddenOnSheet && 'max-md:hidden')}>
                        <Orb size={HEADER_ORB_SIZE} state={orbState} paused={orbPaused} facing="right" />
                    </div>
                </div>
                {actions && <div className="flex items-center gap-1.5">{actions}</div>}
            </div>
            {tabs}
        </div>
    )
}

/** Closes the Chief of Staff's column: it folds a docked one away, and is a cross on a sheet or a floating window. */
export function ForemanCloseButton({ anchor, onClose, closeDisabledReason }: Pick<ForemanHeaderBarProps, 'anchor' | 'onClose' | 'closeDisabledReason'>) {
    const t = useKitTranslations()
    const DesktopCloseIcon = CLOSE_ICONS[anchor]
    const button = (
        <Button variant="ghost" size="icon-sm" aria-label={t('foreman.header.closeChat')} disabled={Boolean(closeDisabledReason)} onClick={onClose}>
            {/* Collapsing a side panel means nothing when the conversation is a sheet, or when it
                floats: there it is a cross. */}
            <DesktopCloseIcon className="size-3.5 max-md:hidden" />
            <XIcon className="size-3.5 md:hidden" />
        </Button>
    )
    if (closeDisabledReason)
        return (
            // Not on a sheet: a touch screen does not open the tooltip, it would leave a greyed-out cross for no visible reason.
            <div className="max-md:hidden">
                <TooltipDisabledReason reason={closeDisabledReason} side="bottom">
                    {button}
                </TooltipDisabledReason>
            </div>
        )
    return (
        <TooltipLabeled label={t('close')} side="bottom">
            {button}
        </TooltipLabeled>
    )
}
