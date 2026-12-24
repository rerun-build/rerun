'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { cn } from '../cn'
import { GLIDE, MOTION } from '../motion'

type Follow = 'hover' | 'focus'
type Box = { x: number; y: number; width: number; height: number; borderRadius: string; destructive: boolean }

const LIST = 'data-glide-list'
const ROWS: Record<Follow, string> = {
    hover: '[data-glide-row]',
    focus: '[role^="menuitem"]:not([data-glide="off"])',
}
// Long enough to cross the gap between two rows without the highlight blinking off.
const GAP_MS = 80
const DRAG_PX = 4

// From the layout, not from the screen: a menu is still scaling while it opens.
function boxOf(row: HTMLElement, list: HTMLElement): Box {
    let x = row.offsetLeft
    let y = row.offsetTop
    let parent = row.offsetParent
    while (parent instanceof HTMLElement && parent !== list && list.contains(parent)) {
        x += parent.offsetLeft + parent.clientLeft - parent.scrollLeft
        y += parent.offsetTop + parent.clientTop - parent.scrollTop
        parent = parent.offsetParent
    }
    return { x, y, width: row.offsetWidth, height: row.offsetHeight, borderRadius: getComputedStyle(row).borderRadius, destructive: row.dataset.variant === 'destructive' }
}

function sameBox(a: Box | null, b: Box) {
    return a !== null && (Object.keys(b) as (keyof Box)[]).every(key => a[key] === b[key])
}

// The one highlight of a list: it glides to the row under the pointer or the keyboard instead of
// blinking off one row and on the next. First child of a `relative` list whose rows are `relative` too,
// so it stays under their text. `hover`: a navigation column, whose rows carry `data-glide-row` (left out
// of the selected one). `focus`: a Radix menu, which moves the focus to the row it highlights; a row with
// a surface of its own opts out with `data-glide="off"`.
export function Glide({ follow = 'hover', className = 'bg-popover-hover' }: { follow?: Follow; className?: string }) {
    const anchorRef = useRef<HTMLSpanElement>(null)
    const [box, setBox] = useState<Box | null>(null)

    useEffect(() => {
        const list = anchorRef.current?.parentElement
        if (!list) return
        const rows = ROWS[follow]
        let row: HTMLElement | null = null
        let timer: ReturnType<typeof setTimeout> | undefined
        let press: { x: number; y: number } | null = null

        const rowOf = (target: EventTarget | null) => {
            const found = target instanceof Element ? target.closest<HTMLElement>(rows) : null
            return found?.closest(`[${LIST}]`) === list ? found : null
        }
        // A menu keeps the row of its open submenu lit while the focus is in there.
        const litByFocus = () => {
            if (follow === 'hover') return null
            const opened = [...list.querySelectorAll<HTMLElement>('[aria-haspopup="menu"][data-state="open"]')]
            return rowOf(document.activeElement) ?? opened.find(item => rowOf(item) === item) ?? null
        }

        const douse = () => {
            clearTimeout(timer)
            row = null
            resizes.disconnect()
            changes.disconnect()
            setBox(null)
        }
        const measure = () => {
            if (!row) return
            if (!row.isConnected || !row.matches(rows)) return douse()
            const next = boxOf(row, list)
            setBox(current => (sameBox(current, next) ? current : next))
        }
        const resizes = new ResizeObserver(measure)
        const changes = new MutationObserver(measure)
        const light = (next: HTMLElement) => {
            clearTimeout(timer)
            if (next !== row) {
                row = next
                resizes.disconnect()
                resizes.observe(list)
                resizes.observe(next)
                changes.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-glide-row'] })
            }
            measure()
        }
        const settle = () => {
            clearTimeout(timer)
            timer = setTimeout(() => {
                const next = litByFocus()
                if (next) light(next)
                else douse()
            }, GAP_MS)
        }
        const follows = (next: HTMLElement | null) => (next ? light(next) : settle())

        const onFocusIn = (event: FocusEvent) => {
            if (follow === 'focus') follows(litByFocus())
            else if (event.target instanceof Element && event.target.matches(':focus-visible')) follows(rowOf(event.target))
        }
        const onPointerOver = (event: PointerEvent) => {
            if (event.pointerType !== 'touch' && event.buttons === 0) follows(rowOf(event.target))
        }
        const onPointerDown = (event: PointerEvent) => {
            press = { x: event.clientX, y: event.clientY }
        }
        // A row being dragged leaves its place: nothing stays lit behind it.
        const onPointerMove = (event: PointerEvent) => {
            if (row && press && event.buttons !== 0 && Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_PX) douse()
        }

        const listening = new AbortController()
        const { signal } = listening
        list.setAttribute(LIST, '')
        list.addEventListener('focusin', onFocusIn, { signal })
        list.addEventListener('focusout', settle, { signal })
        if (follow === 'hover') {
            list.addEventListener('pointerover', onPointerOver, { signal })
            list.addEventListener('pointerleave', settle, { signal })
            list.addEventListener('pointerdown', onPointerDown, { signal })
            list.addEventListener('pointermove', onPointerMove, { signal })
        }
        return () => {
            clearTimeout(timer)
            listening.abort()
            resizes.disconnect()
            changes.disconnect()
            list.removeAttribute(LIST)
        }
    }, [follow])

    const { destructive = false, ...place } = box ?? {}
    return (
        <span ref={anchorRef} aria-hidden className="contents">
            <AnimatePresence>
                {box && (
                    <motion.span
                        data-slot="glide"
                        initial={{ ...MOTION.fade.initial, ...place }}
                        animate={{ ...MOTION.fade.animate, ...place }}
                        exit={MOTION.fade.exit}
                        transition={GLIDE}
                        className={cn('pointer-events-none absolute top-0 left-0 transition-colors duration-(--motion-fast) ease-standard', destructive ? 'bg-destructive/10 dark:bg-destructive/20' : className)}
                    />
                )}
            </AnimatePresence>
        </span>
    )
}
