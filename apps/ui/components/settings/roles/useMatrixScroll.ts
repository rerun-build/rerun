'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type MatrixEdges = { left: boolean; right: boolean; bottom: boolean }

// Where the matrix can still scroll, for the fades on its edges.
export function useMatrixScroll() {
    const scroller = useRef<HTMLDivElement>(null)
    const [edges, setEdges] = useState<MatrixEdges>({ left: false, right: false, bottom: false })

    const read = useCallback(() => {
        const element = scroller.current
        if (!element) return
        const left = Math.abs(element.scrollLeft)
        setEdges({ left: left > 1, right: left + element.clientWidth < element.scrollWidth - 1, bottom: element.scrollTop + element.clientHeight < element.scrollHeight - 1 })
    }, [])

    useEffect(() => {
        const element = scroller.current
        if (!element) return
        read()
        element.addEventListener('scroll', read, { passive: true })
        const observer = new ResizeObserver(read)
        observer.observe(element)
        if (element.firstElementChild) observer.observe(element.firstElementChild)
        return () => {
            element.removeEventListener('scroll', read)
            observer.disconnect()
        }
    }, [read])

    // Brings the newest role, the last column, into view.
    const showLastRole = useCallback(() => {
        requestAnimationFrame(() => {
            const element = scroller.current
            if (element) element.scrollTo({ left: element.scrollWidth, behavior: 'smooth' })
        })
    }, [])

    return { scroller, edges, showLastRole }
}
