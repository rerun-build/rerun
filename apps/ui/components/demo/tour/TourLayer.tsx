'use client'

import { useElementSize } from '@rerun/ui/primitives'
import { SPRING } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import type { TourSide } from './tour-steps'
import type { TourRect } from './useTourRect'

const GAP = 14
const EDGE = 16

/** Over the whole app, menus included. A press on the tour is not a press outside the menu it shows. */
export function TourLayer({ children }: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const layer = ref.current
        const hold = (event: Event) => event.stopPropagation()
        layer?.addEventListener('pointerdown', hold)
        return () => layer?.removeEventListener('pointerdown', hold)
    }, [])
    return createPortal(
        <div ref={ref} className="fixed inset-0 z-[70] overflow-hidden">
            {children}
        </div>,
        document.body,
    )
}

const clamp = (value: number, size: number, room: number) => Math.max(EDGE, Math.min(value, room - size - EDGE))

function placeBeside(rect: TourRect, side: TourSide, width: number, height: number) {
    const room = { width: window.innerWidth, height: window.innerHeight }
    const right = rect.x + rect.width + GAP
    const left = rect.x - GAP - width
    const mirrored = document.documentElement.dir === 'rtl'
    const fitsBeside = mirrored ? left >= EDGE : right + width + EDGE <= room.width
    const fitsTop = rect.y - GAP - height - EDGE >= 0
    if (side === 'beside' ? fitsBeside : !fitsTop && fitsBeside) return { x: mirrored ? left : right, y: clamp(rect.y, height, room.height) }
    if (fitsTop) return { x: clamp(rect.x, width, room.width), y: rect.y - GAP - height }
    return { x: clamp(rect.x + rect.width - width, width, room.width), y: clamp(rect.y + rect.height + GAP, height, room.height) }
}

/** What the tour says, beside what it shows. `zoom` gives its text back its size when the site draws the app smaller. */
export function TourFloat({ rect, side, zoom, children }: { rect: TourRect; side: TourSide; zoom: number; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null)
    const size = useElementSize(ref)
    const measured = size.width > 0
    const place = placeBeside(rect, side, size.width, size.height)
    return (
        <motion.div ref={ref} initial={false} animate={{ ...place, opacity: measured ? 1 : 0 }} transition={measured ? SPRING.soft : { duration: 0 }} className="absolute top-0 left-0 w-max">
            <div style={{ zoom }}>{children}</div>
        </motion.div>
    )
}
