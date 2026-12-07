'use client'

import { startTransition, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'

import { cn } from '../cn'
import { CheckCheckIcon, InboxIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { usePrefersReducedMotion } from '../motion'
import { Button, Chip, EmptyState, useScrollFade } from '../primitives'
import { TooltipDisabledReason, TooltipLabeled } from '../primitives/tooltip'
import { useStepDirection } from '../steps'
import { InboxCornerCard } from './InboxCornerCard'
import { InboxPopover } from './InboxPopover'
import { InboxRow } from './InboxRow'
import { InboxSections } from './InboxSections'
import { LIST_DEFAULT_MAX_HEIGHT } from './list-height'
import { RunningLine } from './RunningLine'
import type { InboxAnnouncement, InboxEntry, RowMenuProps } from './types'
import { useResizableListHeight } from './useResizableListHeight'
import { useSectionNavigation } from './useSectionNavigation'

export { InboxRow }
export type { InboxAnnouncement, InboxEntry, RowMenuProps }

export type InboxSurfaceProps<T extends InboxEntry> = {
    items: T[]
    /** One coworker id per conversation still running, for the line above the list. */
    running?: string[]
    open: boolean
    onOpenChange: (open: boolean) => void
    onOpenItem: (item: T) => void
    onMarkRead: (item: T) => void
    onMarkAllRead?: () => void
    /** In place of the « Mark all as read » button while there is something to mark: a menu the app brings. */
    markAllControl?: ReactNode
    /** False removes the Preferences button: a showcase has no settings to open, and leaving it
     *  disabled only adds a dimmed label. */
    showSettings?: boolean
    /** Without it, Preferences stays on show but disabled, with `settingsDisabledReason` as its tooltip. */
    onOpenSettings?: () => void
    settingsDisabledReason?: string
    /** Bumped each time a new item lands: the pill sends out one ring to say so. */
    pulse?: number
    /** Set while a dialog portaled out of the card is up: its clicks and its Escape are its own. */
    keepOpen?: boolean
    resizable?: boolean
    /** Any CSS length, a `var()` included, for a card bounded by something other than the viewport. */
    listMaxHeight?: string
    cardClassName?: string
    /** The arrival the hub announces: one of its rows, perched above the pill until it folds back in. */
    announcement?: InboxAnnouncement | null
    onAnnouncementClick?: () => void
    /** True while the pointer or the focus is on the announcement. */
    onAnnouncementHoldChange?: (held: boolean) => void
    /** Under a row: why it reached you. */
    rowReason?: (item: T) => ReactNode
    /** Beside a row: what can be changed about it, a menu the app brings. A component, not a render function, so the memoised row keeps its props stable. */
    RowMenu?: ComponentType<RowMenuProps<T>>
    /** True while a row's menu is open: it is portaled out of the card, which would otherwise close on its clicks. */
    onRowMenuOpenChange?: (open: boolean) => void
    /** When set, the card rises from the pill around this body instead of the list. */
    detail?: ReactNode
    /** Names the detail shown: a new key slides the next one in. */
    detailKey?: string
    detailClassName?: string
    /** `pill`: the board's corner, the pill grows into the card. `row`: a line of a list's header, the card drops under it. */
    trigger?: 'pill' | 'row'
    /** At the right of the open card's footer, beside the counts that fold it back. A `row` card only has a footer when it is set. */
    footerAction?: ReactNode
}

/**
 * The inbox: its open and close, the list both of its triggers show, and the trigger that holds them
 * (`InboxCornerCard` for the pill, `InboxPopover` for the row).
 */
export function InboxSurface<T extends InboxEntry>({
    items,
    running = [],
    open,
    onOpenChange,
    onOpenItem,
    onMarkRead,
    onMarkAllRead,
    markAllControl,
    onOpenSettings,
    showSettings = true,
    settingsDisabledReason,
    pulse = 0,
    keepOpen = false,
    resizable = true,
    listMaxHeight: defaultListMaxHeight = LIST_DEFAULT_MAX_HEIGHT,
    cardClassName = 'w-[calc(100vw-2rem)] sm:w-96',
    announcement = null,
    onAnnouncementClick,
    onAnnouncementHoldChange,
    rowReason,
    RowMenu,
    onRowMenuOpenChange,
    detail = null,
    detailKey = '',
    detailClassName = 'w-[calc(100vw-2rem)] sm:w-[340px]',
    trigger = 'pill',
    footerAction = null,
}: InboxSurfaceProps<T>) {
    const t = useKitTranslations()
    const reducedMotion = usePrefersReducedMotion()
    const cardId = useId()
    const rootRef = useRef<HTMLDivElement>(null)
    const dropLayerRef = useRef<HTMLDivElement>(null)
    const pillRef = useRef<HTMLButtonElement>(null)
    const [pillWidth, setPillWidth] = useState(0)
    const [listEl, setListEl] = useState<HTMLDivElement | null>(null)
    const resize = useResizableListHeight(listEl, defaultListMaxHeight)
    const mask = useScrollFade(listEl)
    // Closing only starts the card's fold: the pill stays hidden until the card has shrunk back to its
    // size, or both shadows stack up while it folds and the pill's beam pops in over it.
    const hasDetail = detail !== null && detail !== undefined
    const cardOpen = open || hasDetail
    const [cardMounted, setCardMounted] = useState(cardOpen)
    if (cardOpen && !cardMounted) setCardMounted(true)
    const refocusPillRef = useRef(false)
    // A card that closes keeps what it showed until it is gone: closing a detail clears it at once,
    // and the list would otherwise slide back in and resize the card while it folds or fades out.
    const lastShownRef = useRef({ detail, detailKey, detailClassName })
    useLayoutEffect(() => {
        if (cardOpen) lastShownRef.current = { detail, detailKey, detailClassName }
    })
    const shown = cardOpen ? { detail, detailKey, detailClassName } : lastShownRef.current
    const showsDetail = shown.detail !== null && shown.detail !== undefined
    const direction = useStepDirection(showsDetail ? 1 : 0)
    const { sections, shownSection, jumpToSection, jumping, scrolledBack } = useSectionNavigation(items, listEl, cardOpen, reducedMotion)

    useEffect(() => {
        if (cardMounted || !refocusPillRef.current) return
        refocusPillRef.current = false
        pillRef.current?.focus()
    }, [cardMounted])

    // The pill is hidden under the open card: it can only take the focus back once it shows again.
    const closeToPill = () => {
        refocusPillRef.current = true
        onOpenChange(false)
    }

    // Mounting the card and its rows is the heaviest render of the inbox: as a transition it is sliced
    // across frames instead of freezing the one that follows the click.
    const togglePill = () => startTransition(() => onOpenChange(!open))

    // The card opens from, and folds back into, the pill's exact size.
    useEffect(() => {
        const pill = pillRef.current
        if (!pill) return
        const observer = new ResizeObserver(() => setPillWidth(pill.offsetWidth))
        observer.observe(pill)
        return () => observer.disconnect()
    }, [])

    // The row's card is a Popover, which brings its own outside click and Escape.
    useEffect(() => {
        if (trigger === 'row' || !cardOpen || keepOpen) return
        const onPointerDown = (event: globalThis.PointerEvent) => {
            const target = event.target as Node
            if (rootRef.current?.contains(target) || dropLayerRef.current?.contains(target)) return
            onOpenChange(false)
        }
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
            // Already spent on closing a menu, a dialog or a tooltip on top of the card.
            if (event.key !== 'Escape' || event.defaultPrevented) return
            refocusPillRef.current = true
            onOpenChange(false)
        }
        document.addEventListener('pointerdown', onPointerDown)
        document.addEventListener('keydown', onKeyDown)
        return () => {
            document.removeEventListener('pointerdown', onPointerDown)
            document.removeEventListener('keydown', onKeyDown)
        }
    }, [trigger, cardOpen, keepOpen, onOpenChange])

    const morph = reducedMotion ? { duration: 0 } : { type: 'spring' as const, stiffness: 520, damping: 40 }
    const resizeTransition = reducedMotion ? { duration: 0 } : undefined
    const step = {
        key: showsDetail ? `detail:${shown.detailKey}` : 'list',
        direction: reducedMotion ? 0 : direction,
        showsDetail,
        detail: shown.detail,
        detailClassName: shown.detailClassName,
    }

    // The content fades in CSS, not with motion: inside the step's presence, which skips its first
    // animation, a motion fade would let the content pop in at full opacity while the card unfolds.
    const contentFade = cn('motion-reduce:animate-none motion-reduce:transition-none', cardOpen ? 'animate-in duration-200 fade-in-0' : 'opacity-0 transition-opacity duration-200')

    // Its own compositor layer: rasterized once, then only moved and clipped while the card morphs around it.
    const list = (
        <div className={cn('flex flex-col will-change-transform', trigger === 'pill' && 'border-b border-border', contentFade)}>
            {resizable && (
                <button
                    type="button"
                    aria-label={t('inbox.resize')}
                    {...resize.handleProps}
                    className="absolute top-0 left-1/2 z-10 flex h-5 w-12 -translate-x-1/2 cursor-ns-resize touch-none justify-center pt-1.5 outline-none hover:[&>span]:bg-muted-foreground/50 focus-visible:[&>span]:bg-ring"
                >
                    <span className={cn('h-1 w-8 rounded-full bg-muted-foreground/25 transition-colors', resize.dragging && 'bg-muted-foreground/50')} />
                </button>
            )}

            <div className={cn('flex items-center justify-between gap-3 px-4 pb-2', resizable ? 'pt-5' : 'pt-4')}>
                <h2 className="min-w-0 truncate text-base font-semibold text-foreground">{t('inbox.title')}</h2>
                <div className="flex shrink-0 items-center gap-1.5">
                    {!showSettings ? null : onOpenSettings ? (
                        <Button size="sm" variant="ghost" onClick={onOpenSettings}>
                            {t('inbox.preferences')}
                        </Button>
                    ) : (
                        <TooltipDisabledReason reason={settingsDisabledReason ?? t('inbox.preferencesUnavailable')}>
                            <Button size="sm" variant="ghost" disabled>
                                {t('inbox.preferences')}
                            </Button>
                        </TooltipDisabledReason>
                    )}
                    {items.length === 0 ? (
                        <TooltipDisabledReason reason={t('inbox.nothingToMark')}>
                            <Button size="icon-sm" variant="outline" aria-label={t('inbox.markAllRead')} disabled>
                                <CheckCheckIcon className="size-3.5" />
                            </Button>
                        </TooltipDisabledReason>
                    ) : (
                        (markAllControl ?? (
                            <TooltipLabeled label={t('inbox.markAllRead')}>
                                <Button size="icon-sm" variant="outline" aria-label={t('inbox.markAllRead')} onClick={onMarkAllRead}>
                                    <CheckCheckIcon className="size-3.5" />
                                </Button>
                            </TooltipLabeled>
                        ))
                    )}
                </div>
            </div>

            {sections.length > 1 && (
                <div className="flex flex-wrap gap-1.5 px-4 pb-2">
                    {sections.map(section => (
                        <Chip key={section.key} selected={section.key === shownSection} onClick={() => jumpToSection(section.key)}>
                            {t(`inbox.sections.${section.key}`)} <span className="ms-0.5 tabular-nums opacity-60">{section.items.reduce((sum, item) => sum + (item.count ?? 1), 0)}</span>
                        </Chip>
                    ))}
                </div>
            )}

            {running.length > 0 && <RunningLine agentIds={running} />}

            <div
                ref={setListEl}
                style={{ maxHeight: resize.listMaxHeight, maskImage: mask, WebkitMaskImage: mask }}
                className={cn('relative overflow-y-auto overscroll-contain px-2 pb-2', !resize.dragging && 'transition-[max-height] duration-300 ease-out motion-reduce:transition-none')}
            >
                <div>
                    {sections.length === 0 ? (
                        <EmptyState icon={InboxIcon} title={t('inbox.empty.title')} description={t('inbox.empty.description')} className="py-8" />
                    ) : (
                        <InboxSections
                            sections={sections}
                            startWithAllRows={scrolledBack}
                            revealAll={jumping}
                            renderRow={item => <InboxRow key={item.id} item={item} onOpen={onOpenItem} onMarkRead={onMarkRead} reason={rowReason?.(item)} Menu={RowMenu} onMenuOpenChange={onRowMenuOpenChange} />}
                        />
                    )}
                </div>
            </div>
        </div>
    )

    const shared = {
        rootRef,
        pillRef,
        cardId,
        items,
        open,
        cardOpen,
        onToggle: togglePill,
        pulse,
        reducedMotion,
        morph,
        resizeTransition,
        step,
        list,
        cardClassName,
        dragging: resize.dragging,
        footerAction,
        announcement,
        onAnnouncementClick,
        onAnnouncementHoldChange,
    }

    if (trigger === 'row') return <InboxPopover {...shared} dropLayerRef={dropLayerRef} keepOpen={keepOpen} onOpenChange={onOpenChange} />

    return <InboxCornerCard {...shared} cardMounted={cardMounted} onClose={closeToPill} onFolded={() => setCardMounted(false)} pillWidth={pillWidth} contentFade={contentFade} />
}
