'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { IconAction } from '@/components/desktop-shell/browser/DesktopBrowserDialog'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { ChevronUpIcon, GripVerticalIcon, MinusIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type WindowSize = { width: number; height: number }
export type Offset = { x: number; y: number }

// What stays in the viewport of a window dragged away: a piece of its bar wide enough to grab back.
const GRAB_MARGIN = 80
const BAR_HEIGHT = 44
const MIN_SIZE: WindowSize = { width: 320, height: 240 }

// Each edge moves the sides it touches: -1 the left one, 1 the right or the bottom one, 0 none.
const EDGES = [
    { id: 'left', x: -1, y: 0, className: 'inset-y-0 left-0 w-1.5 cursor-ew-resize' },
    { id: 'right', x: 1, y: 0, className: 'inset-y-0 right-0 w-1.5 cursor-ew-resize' },
    { id: 'bottom', x: 0, y: 1, className: 'inset-x-0 bottom-0 h-1.5 cursor-ns-resize' },
    { id: 'bottom-left', x: -1, y: 1, className: 'bottom-0 left-0 size-4 cursor-nesw-resize' },
    { id: 'bottom-right', x: 1, y: 1, className: 'right-0 bottom-0 size-4 cursor-nwse-resize' },
] as const
type Edge = (typeof EDGES)[number]

type FloatingWindowProps = {
    title: string
    // Before the title on the pill.
    icon: ReactNode
    // After the title on the pill.
    pillEnd?: ReactNode
    // Between the grip and the window's own buttons.
    bar: ReactNode
    onClose: () => void
    onFocus?: () => void
    // Kept by the caller: opening the same thing again unfolds it.
    minimized: boolean
    onMinimizedChange: (minimized: boolean) => void
    zIndex?: number
    // The window takes the focus when it opens, then each time this changes. Without it, it never does by itself.
    focusKey?: number
    initialOffset?: Offset
    // Where the pill goes when the window folds; without it, where the window is.
    pillOffset?: Offset
    // A CSS width, or a size its edges can change.
    width?: string
    initialSize?: WindowSize
    // `moving`: the window follows the pointer, which a frame inside it would catch.
    children: (state: { moving: boolean; hidden: boolean }) => ReactNode
}

// A window over the app that keeps something in view while the person goes on writing to the coworker:
// a page, a link, a file. Its bar moves it, what is under it stays clickable. Minimized, its content
// stays mounted under the pill, so it comes back as it was left.
export function FloatingWindow({ title, icon, pillEnd, bar, onClose, onFocus, minimized, onMinimizedChange, zIndex, focusKey, initialOffset, pillOffset, width, initialSize, children }: FloatingWindowProps) {
    const t = useTranslations('desktopShell.window')
    const browserT = useTranslations('desktopShell.browser')
    const [windowOffset, setWindowOffset] = useState<Offset>(initialOffset ?? { x: 0, y: 0 })
    const [ownPillOffset, setOwnPillOffset] = useState<Offset | null>(pillOffset ?? null)
    const pillApart = minimized && ownPillOffset !== null
    const offset = pillApart ? ownPillOffset : windowOffset
    const [size, setSize] = useState<WindowSize | null>(initialSize ?? null)
    const [moving, setMoving] = useState(false)
    const start = useRef<{ x: number; y: number; offset: Offset } | null>(null)
    const section = useRef<HTMLElement>(null)

    // `current` is the offset the window is drawn with now: without it, its place in the host.
    const clamp = useCallback((next: Offset, current: Offset): Offset => {
        const element = section.current
        if (!element) return next
        const rect = element.getBoundingClientRect()
        const baseX = rect.left - current.x
        const baseY = rect.top - current.y
        const x = Math.min(Math.max(next.x, GRAB_MARGIN - rect.width - baseX), window.innerWidth - GRAB_MARGIN - baseX)
        const y = Math.min(Math.max(next.y, -baseY), window.innerHeight - BAR_HEIGHT - baseY)
        return { x, y }
    }, [])

    useEffect(() => {
        const inView = (current: Offset) => {
            const next = clamp(current, current)
            return next.x === current.x && next.y === current.y ? current : next
        }
        const keepInView = () => (pillApart ? setOwnPillOffset(current => current && inView(current)) : setWindowOffset(inView))
        keepInView()
        window.addEventListener('resize', keepInView)
        return () => window.removeEventListener('resize', keepInView)
    }, [clamp, width, minimized, pillApart])

    useEffect(() => {
        if (focusKey !== undefined) section.current?.focus({ preventScroll: true })
    }, [focusKey])

    // The button pressed goes away with the bar or the pill: the focus stays in the window.
    const fold = (next: boolean) => {
        section.current?.focus({ preventScroll: true })
        onMinimizedChange(next)
    }
    // Even when a tooltip of the bar takes the same key, one press closes the window, and only it.
    const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        onClose()
    }

    const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
        onFocus?.()
        if ((event.target as HTMLElement).closest('button, a, [role="tab"]')) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, y: event.clientY, offset }
        setMoving(true)
    }
    const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
        if (!start.current) return
        const move = pillApart ? setOwnPillOffset : setWindowOffset
        move(clamp({ x: start.current.offset.x + event.clientX - start.current.x, y: start.current.offset.y + event.clientY - start.current.y }, offset))
    }
    const onPointerUp = () => {
        start.current = null
        setMoving(false)
    }
    const dragHandlers = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp }
    const grabCursor = moving ? 'cursor-grabbing' : 'cursor-grab'

    return (
        <motion.section
            ref={section}
            {...MOTION.rise}
            aria-label={title}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            onPointerDownCapture={minimized ? undefined : onFocus}
            {...(minimized ? dragHandlers : {})}
            style={{ translate: `${offset.x}px ${offset.y}px`, zIndex, width: minimized ? undefined : size ? size.width : width, height: minimized || !size ? undefined : size.height }}
            className={cn(
                'max-w-full border border-border bg-background shadow-xl outline-none',
                minimized ? cn('flex h-10 w-fit items-center gap-1 rounded-full ps-1 pe-1 touch-none select-none', grabCursor) : '@container flex flex-col overflow-hidden rounded-xl'
            )}
        >
            {minimized ? (
                <>
                    <Grip />
                    <span className="flex min-w-0 items-center gap-1.5 text-[0.8rem]">
                        {icon}
                        <span className="max-w-48 truncate">{title}</span>
                        {pillEnd}
                    </span>
                    <IconAction label={t('restore')} icon={ChevronUpIcon} onClick={() => fold(false)} />
                    <IconAction label={browserT('close')} icon={XIcon} onClick={onClose} />
                </>
            ) : (
                <div {...dragHandlers} className={cn('flex h-11 shrink-0 touch-none items-center gap-0.5 border-b border-border px-1 select-none', grabCursor)}>
                    <Grip />
                    {bar}
                    <IconAction label={t('minimize')} icon={MinusIcon} onClick={() => fold(true)} />
                    <IconAction label={browserT('close')} icon={XIcon} onClick={onClose} />
                </div>
            )}
            {children({ moving, hidden: minimized })}
            {size && !minimized && <ResizeEdges size={size} offset={offset} onChange={(next, place) => (setSize(next), setWindowOffset(place))} onMoving={setMoving} />}
        </motion.section>
    )
}

function ResizeEdges({ size, offset, onChange, onMoving }: { size: WindowSize; offset: Offset; onChange: (size: WindowSize, offset: Offset) => void; onMoving: (moving: boolean) => void }) {
    const start = useRef<{ x: number; y: number; size: WindowSize; offset: Offset } | null>(null)
    const release = () => {
        start.current = null
        onMoving(false)
    }
    const follow = (edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => {
        const from = start.current
        if (!from) return
        const width = edge.x === 0 ? from.size.width : Math.max(MIN_SIZE.width, Math.min(window.innerWidth - 16, from.size.width + edge.x * (event.clientX - from.x)))
        const height = edge.y === 0 ? from.size.height : Math.max(MIN_SIZE.height, Math.min(window.innerHeight - 16, from.size.height + event.clientY - from.y))
        // The right side stays where it is while the left one moves.
        onChange({ width, height }, edge.x === -1 ? { x: from.offset.x + from.size.width - width, y: from.offset.y } : from.offset)
    }
    return EDGES.map(edge => (
        <span
            key={edge.id}
            aria-hidden
            onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId)
                start.current = { x: event.clientX, y: event.clientY, size, offset }
                onMoving(true)
            }}
            onPointerMove={follow(edge)}
            onPointerUp={release}
            onPointerCancel={release}
            className={cn('absolute z-10 touch-none', edge.className)}
        />
    ))
}

function Grip() {
    const t = useTranslations('desktopShell.window')
    return (
        <TooltipLabeled label={t('move')}>
            <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
                <GripVerticalIcon className="size-3.5" />
            </span>
        </TooltipLabeled>
    )
}
