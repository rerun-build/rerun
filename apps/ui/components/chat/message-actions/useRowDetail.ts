import { useLayoutEffect, useRef, useState } from 'react'

const DETAILS = ['keys', 'labels', 'icons'] as const

type RowDetail = (typeof DETAILS)[number]

// How much a row of buttons can say on one line: its labels and keys, its labels, or its icons alone.
// Measured rather than set by a breakpoint: the room a label takes changes with the language.
export function useRowDetail(contentKey: string) {
    const ref = useRef<HTMLDivElement>(null)
    const [detail, setDetail] = useState<RowDetail>('keys')

    useLayoutEffect(() => {
        const row = ref.current
        const room = row?.closest<HTMLElement>('[data-message-id]')
        if (!row || !room) return
        let measuredWidth = -1
        const fit = () => {
            if (room.clientWidth === measuredWidth) return
            measuredWidth = room.clientWidth
            const fitting = DETAILS.find(candidate => {
                row.dataset.detail = candidate
                return row.scrollWidth <= row.clientWidth
            })
            row.dataset.detail = fitting ?? 'icons'
            setDetail(fitting ?? 'icons')
        }
        fit()
        const observer = new ResizeObserver(fit)
        observer.observe(room)
        return () => observer.disconnect()
    }, [contentKey])

    return { ref, detail }
}
