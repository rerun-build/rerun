'use client'

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

import { clampListHeight, DRAG_THRESHOLD, heightAfterResizeKey, isResizeKey, LIST_MAX_HEIGHT, LIST_MIN_HEIGHT, listMaxHeightFor } from './list-height'

type Drag = { startY: number; startHeight: number; moved: boolean; height: number | null; frame: number | null }

/** The list's height, set by dragging its handle, clicking it (tallest or back to the default) or its arrow keys. */
export function useResizableListHeight(listEl: HTMLDivElement | null, defaultListMaxHeight: string) {
    const [listHeight, setListHeight] = useState<number | null>(null)
    const [dragging, setDragging] = useState(false)
    const dragRef = useRef<Drag | null>(null)
    const justDraggedRef = useRef(false)

    const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
        if (!listEl) return
        event.currentTarget.setPointerCapture(event.pointerId)
        dragRef.current = { startY: event.clientY, startHeight: listEl.clientHeight, moved: false, height: null, frame: null }
    }
    // The height is written straight to the list while dragging, at most once a frame: a React render
    // per pointermove re-rendered every row and made the drag stutter. State only catches up on release.
    const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current
        if (!drag || !listEl) return
        const delta = drag.startY - event.clientY
        if (!drag.moved && Math.abs(delta) < DRAG_THRESHOLD) return
        if (!drag.moved) {
            drag.moved = true
            setDragging(true)
        }
        drag.height = clampListHeight(drag.startHeight + delta, window.innerHeight)
        drag.frame ??= requestAnimationFrame(() => {
            drag.frame = null
            if (drag.height !== null) listEl.style.maxHeight = listMaxHeightFor(drag.height, defaultListMaxHeight)
        })
    }
    const onPointerUp = () => {
        const drag = dragRef.current
        if (drag?.frame != null) cancelAnimationFrame(drag.frame)
        if (drag?.height != null) setListHeight(drag.height)
        justDraggedRef.current = drag?.moved ?? false
        dragRef.current = null
        setDragging(false)
    }
    const onClick = () => {
        if (justDraggedRef.current) {
            justDraggedRef.current = false
            return
        }
        setListHeight(height => (height === null ? LIST_MAX_HEIGHT : null))
    }
    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (!isResizeKey(event.key)) return
        event.preventDefault()
        setListHeight(heightAfterResizeKey(listEl?.clientHeight ?? LIST_MIN_HEIGHT, event.key, window.innerHeight))
    }

    return {
        listMaxHeight: listMaxHeightFor(listHeight, defaultListMaxHeight),
        dragging,
        handleProps: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClick, onKeyDown },
    }
}
