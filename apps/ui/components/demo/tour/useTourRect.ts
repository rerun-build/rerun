import { useEffect, useRef, useState } from 'react'

export type TourRect = { x: number; y: number; width: number; height: number }

const MARGIN = 6
const NOTICEABLE = 1

function around(elements: Element[]): TourRect | null {
    const boxes = elements.map(element => element.getBoundingClientRect()).filter(box => box.width > 0 && box.height > 0)
    if (boxes.length === 0) return null
    const left = Math.max(0, Math.min(...boxes.map(box => box.left)) - MARGIN)
    const top = Math.max(0, Math.min(...boxes.map(box => box.top)) - MARGIN)
    const right = Math.min(window.innerWidth, Math.max(...boxes.map(box => box.right)) + MARGIN)
    const bottom = Math.min(window.innerHeight, Math.max(...boxes.map(box => box.bottom)) + MARGIN)
    return { x: left, y: top, width: right - left, height: bottom - top }
}

const moved = (a: TourRect | null, b: TourRect | null) => !a || !b || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) > NOTICEABLE

/** Where what the tour points at stands, followed for as long as the tour runs: a menu opens, a chat scrolls. */
export function useTourRect(find: () => Element[]): TourRect | null {
    const [rect, setRect] = useState<TourRect | null>(null)
    const latest = useRef(find)
    useEffect(() => {
        latest.current = find
    })
    useEffect(() => {
        let frame = 0
        const follow = () => {
            const next = around(latest.current())
            // Between two screens nothing is there for an instant: the light waits where it was.
            if (next) setRect(held => (moved(held, next) ? next : held))
            frame = requestAnimationFrame(follow)
        }
        frame = requestAnimationFrame(follow)
        return () => cancelAnimationFrame(frame)
    }, [])
    return rect
}
