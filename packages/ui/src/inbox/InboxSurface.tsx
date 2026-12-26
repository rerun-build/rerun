'use client'

import { AnimatePresence, motion } from 'motion/react'
import { startTransition, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'

import { cn } from '../cn'
import { Settings2Icon } from '../icons'
import { useKitTranslations } from '../locale'
import { MOTION, usePrefersReducedMotion } from '../motion'
import { Button, scrollFadeMask, useScrollEdges } from '../primitives'
import { TooltipDisabledReason, TooltipLabeled } from '../primitives/tooltip'
import { useStepDirection } from '../steps'
import { ChiefOfStaffCard } from './ChiefOfStaffCard'
import { InboxCornerCard } from './InboxCornerCard'
import { InboxPopover } from './InboxPopover'
import { InboxRow } from './InboxRow'
import { LIST_DEFAULT_MAX_HEIGHT } from './list-height'
import type { ChiefOfStaffRecap, InboxAnnouncement, InboxEntry, RowDecisionProps } from './types'
import { useListScroll } from './useListScroll'
import { useResizableListHeight } from './useResizableListHeight'
import { WaitingList } from './WaitingList'

export { InboxRow }
export type { ChiefOfStaffRecap, InboxAnnouncement, InboxEntry, RowDecisionProps }

export type InboxSurfaceProps<T extends InboxEntry> = {
    /** What waits on the person. The list shows it newest first. */
    items: T[]
    open: boolean
    onOpenChange: (open: boolean) => void
    onOpenItem: (item: T) => void
    /** What the Chief of Staff has to tell on its own: a card pinned on top of the list, which scrolls under it while it leaves room for some rows. */
    recap?: ChiefOfStaffRecap | null
    /** Opens the recap's conversation; the card leaves the list at once. */
    onOpenRecap?: (recap: ChiefOfStaffRecap) => void
    /** The coloured grain behind the recap's title: the app's shader, which the kit does not carry, without a fade of its own. */
    recapBand?: ReactNode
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
    /** Under a row's text: the buttons that settle it, a component the app brings. A component, not a render function, so the memoised row keeps its props stable. */
    RowDecision?: ComponentType<RowDecisionProps<T>>
    /** When set, the card rises from the pill around this body instead of the list. */
    detail?: ReactNode
    /** Names the detail shown: a new key slides the next one in. */
    detailKey?: string
    detailClassName?: string
    /** `pill`: the board's corner, the pill grows into the card. `row`: a line of a list's header, the card drops under it. */
    trigger?: 'pill' | 'row'
    /** At the right of the open card's footer, beside the counts that fold it back. A `row` card only has a footer when it is set. */
    footerAction?: ReactNode
    /** Puts a row aside without answering it: the row folds away at once. Without it rows have no such button. */
    onMarkRead?: (item: T) => void
    /** Beside Preferences, at the top of the list: the app's menu that marks everything read or clears it. */
    headerAction?: ReactNode
}

/**
 * The inbox: its open and close, the list both of its triggers show, and the trigger that holds them
 * (`InboxCornerCard` for the pill, `InboxPopover` for the row).
 */
export function InboxSurface<T extends InboxEntry>({
    items,
    open,
    onOpenChange,
    onOpenItem,
    recap = null,
    onOpenRecap,
    recapBand,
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
    RowDecision,
    detail = null,
    detailKey = '',
    detailClassName = 'w-[calc(100vw-2rem)] sm:w-[340px]',
    trigger = 'pill',
    footerAction = null,
    onMarkRead,
    headerAction = null,
}: InboxSurfaceProps<T>) {
    const t = useKitTranslations()
    const reducedMotion = usePrefersReducedMotion()
    const cardId = useId()
    const rootRef = useRef<HTMLDivElement>(null)
    const pillRef = useRef<HTMLButtonElement>(null)
    const [pillWidth, setPillWidth] = useState(0)
    const [listEl, setListEl] = useState<HTMLDivElement | null>(null)
    const resize = useResizableListHeight(listEl, defaultListMaxHeight)
    const scrollEdges = useScrollEdges(listEl)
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
    const { scrolledBack } = useListScroll(listEl, cardOpen)
    // A row settled from the list folds away at once, before the next read says it no longer waits.
    // Keyed on its state, so the same conversation waiting again comes back.
    const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set())
    // A row answered from the list stays as it was until its receipt has been read: the answer starts a
    // run, and the next read drops the row before the receipt could show.
    const [held, setHeld] = useState<ReadonlyMap<string, T>>(() => new Map())
    const waiting = useMemo(() => newestFirst(withHeld(items, held)).filter(item => !settled.has(settledKey(item))), [items, held, settled])
    const hold = useCallback((item: T, keep: boolean) => setHeld(previous => withEntry(previous, item, keep)), [])
    const settle = useCallback((item: T) => {
        setSettled(previous => new Set(previous).add(settledKey(item)))
        setHeld(previous => withEntry(previous, item, false))
    }, [])
    const pinned = recap && !settled.has(recapKey(recap)) ? recap : null
    const [pinnedEl, setPinnedEl] = useState<HTMLDivElement | null>(null)
    const sticks = useRecapSticks(listEl, pinnedEl)
    // Under a pinned recap the rows slide beneath an opaque card: a fade at the top would only blur the card.
    const mask = scrollFadeMask(pinned && sticks ? { ...scrollEdges, top: 0 } : scrollEdges)
    const openRecap = (opened: ChiefOfStaffRecap) => {
        setSettled(previous => new Set(previous).add(recapKey(opened)))
        onOpenRecap?.(opened)
    }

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
            if (rootRef.current?.contains(target)) return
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

            <div className={cn('flex items-center justify-between gap-3 px-4 pb-2', resizable ? 'pt-5' : 'pt-3.5')}>
                <h2 className="min-w-0 truncate text-base font-semibold text-foreground">{t('inbox.needsYouRow')}</h2>
                <div className="flex shrink-0 items-center gap-1">
                    {headerAction}
                    {!showSettings ? null : onOpenSettings ? (
                        <TooltipLabeled label={t('inbox.preferences')}>
                            <Button size="icon-sm" variant="ghost" aria-label={t('inbox.preferences')} onClick={onOpenSettings}>
                                <Settings2Icon className="size-4" />
                            </Button>
                        </TooltipLabeled>
                    ) : (
                        <TooltipDisabledReason reason={settingsDisabledReason ?? t('inbox.preferencesUnavailable')}>
                            <Button size="icon-sm" variant="ghost" aria-label={t('inbox.preferences')} disabled>
                                <Settings2Icon className="size-4" />
                            </Button>
                        </TooltipDisabledReason>
                    )}
                </div>
            </div>

            <div
                ref={setListEl}
                style={{ maxHeight: resize.listMaxHeight, maskImage: mask, WebkitMaskImage: mask }}
                className={cn('relative overflow-y-auto overscroll-contain px-2 pb-2', !resize.dragging && 'transition-[max-height] duration-300 ease-out motion-reduce:transition-none')}
            >
                <AnimatePresence initial={false}>
                    {pinned && (
                        <motion.div ref={setPinnedEl} key={recapKey(pinned)} {...MOTION.collapse} className={cn('overflow-hidden pb-2', sticks && 'sticky top-0 z-10', trigger === 'row' ? 'bg-popover' : 'bg-card')}>
                            <ChiefOfStaffCard recap={pinned} onOpen={() => openRecap(pinned)} band={recapBand} />
                        </motion.div>
                    )}
                </AnimatePresence>
                <WaitingList items={waiting} startWithAllRows={scrolledBack} onOpen={onOpenItem} Decision={RowDecision} onHold={hold} onSettled={settle} showSettled={!pinned} onMarkRead={onMarkRead} />
            </div>
        </div>
    )

    const shared = {
        rootRef,
        pillRef,
        cardId,
        items: waiting,
        recapCount: pinned ? 1 : 0,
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

    if (trigger === 'row') return <InboxPopover {...shared} keepOpen={keepOpen} onOpenChange={onOpenChange} />

    return <InboxCornerCard {...shared} cardMounted={cardMounted} onClose={closeToPill} onFolded={() => setCardMounted(false)} pillWidth={pillWidth} contentFade={contentFade} />
}

// What a list too short for its recap still shows under it: about two rows.
const ROOM_UNDER_RECAP_PX = 128

// The recap sticks on top while the rows scroll under it only when the list keeps room for some of them:
// a tall recap in a short list scrolls away with the rows, or no request could be reached.
function useRecapSticks(list: HTMLElement | null, recap: HTMLElement | null): boolean {
    const [sticks, setSticks] = useState(true)
    useEffect(() => {
        if (!list || !recap) return
        const measure = () => setSticks(recap.offsetHeight + ROOM_UNDER_RECAP_PX <= list.clientHeight)
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(list)
        observer.observe(recap)
        return () => observer.disconnect()
    }, [list, recap])
    return sticks
}

const updatedAtOf = (item: InboxEntry) => (item.updatedAt ? Date.parse(item.updatedAt) : 0)

const newestFirst = <T extends InboxEntry>(items: T[]): T[] => [...items].sort((a, b) => updatedAtOf(b) - updatedAtOf(a))

const settledKey = (item: InboxEntry) => `${item.id}@${item.status}@${item.updatedAt ?? ''}`

// A held row shows as it was answered, even when the same conversation already asks again: its new
// request comes in once the receipt has been read.
function withHeld<T extends InboxEntry>(items: T[], held: ReadonlyMap<string, T>): T[] {
    if (held.size === 0) return items
    const live = new Set(items.map(item => item.id))
    return [...items.map(item => held.get(item.id) ?? item), ...[...held.values()].filter(item => !live.has(item.id))]
}

function withEntry<T extends InboxEntry>(map: ReadonlyMap<string, T>, item: T, keep: boolean): ReadonlyMap<string, T> {
    if (keep ? map.has(item.id) : !map.has(item.id)) return map
    const next = new Map(map)
    if (keep) next.set(item.id, item)
    else next.delete(item.id)
    return next
}

const recapKey = (recap: ChiefOfStaffRecap) => `recap:${recap.id}`
