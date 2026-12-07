'use client'

import { useUiDirection } from '../locale'
import type { TextDirection } from '@rerun/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'

export type ScrollFadeOptions = {
    fadeSize?: number
    /** `x` for a row scrolling horizontally: the fade then sits on the left and right. */
    axis?: 'x' | 'y'
    /** Sticks the scroll back to the bottom when the content grows under a reader who was already there. */
    pinBottom?: boolean
}

const EDGE_THRESHOLD = 4

function clampEdge(hidden: number, size: number) {
    return hidden <= EDGE_THRESHOLD ? 0 : Math.min(Math.round(hidden), size)
}

function contentPadding(content: Element | null, axis: 'x' | 'y'): [number, number] {
    if (!content) return [0, 0]
    const style = getComputedStyle(content)
    return axis === 'x' ? [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)] : [parseFloat(style.paddingTop), parseFloat(style.paddingBottom)]
}

/**
 * The mask of a scrolling container: a fade at the top while there is content above, another at the
 * bottom while there is content below, and no mask at all when everything fits in the box (an
 * unconditional mask eats the first and last items when there is nothing to dissolve). A fade never
 * covers more than the content that has already scrolled, the content's inner padding is not part of
 * it: a conversation stuck to the bottom that only overflows by its padding leaves its first message crisp.
 *
 * The element is passed as state, not as a ref: it sometimes comes from a library that owns the
 * container, and a `ref.current` read once at mount would miss the one that is not there yet.
 */
export function useScrollEdges(element: HTMLElement | null, { fadeSize = 24, axis = 'y', pinBottom = false }: ScrollFadeOptions = {}) {
    const atBottomRef = useRef(true)
    const [fade, setFade] = useState({ top: 0, bottom: 0 })

    const update = useCallback(() => {
        if (!element) return
        const scrolled = axis === 'x' ? Math.abs(element.scrollLeft) : element.scrollTop
        const remaining = axis === 'x' ? element.scrollWidth - element.clientWidth - scrolled : element.scrollHeight - element.clientHeight - scrolled
        const [padStart, padEnd] = contentPadding(element.firstElementChild, axis)
        const top = clampEdge(scrolled - padStart, fadeSize)
        const bottom = clampEdge(remaining - padEnd, fadeSize)
        atBottomRef.current = remaining <= EDGE_THRESHOLD
        setFade(prev => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
    }, [element, axis, fadeSize])

    useEffect(() => {
        if (!element) return
        const onResize = () => {
            if (pinBottom && atBottomRef.current) element.scrollTop = element.scrollHeight
            update()
        }
        onResize()
        element.addEventListener('scroll', update, { passive: true })
        // The container AND its content: the mask is recomputed when the box is resized as well as when the
        // content grows under it, as a reply being written does.
        const observer = new ResizeObserver(onResize)
        observer.observe(element)
        if (element.firstElementChild) observer.observe(element.firstElementChild)
        return () => {
            element.removeEventListener('scroll', update)
            observer.disconnect()
        }
    }, [element, pinBottom, update])

    return fade
}

export function scrollFadeMask(fade: { top: number; bottom: number }, axis: 'x' | 'y' = 'y', direction: TextDirection = 'ltr') {
    const stops = [fade.top ? `transparent, black ${fade.top}px` : 'black', fade.bottom ? `black calc(100% - ${fade.bottom}px), transparent` : 'black'].join(', ')

    return fade.top || fade.bottom ? `linear-gradient(${axis === 'y' ? 'to bottom' : direction === 'rtl' ? 'to left' : 'to right'}, ${stops})` : undefined
}

export function useScrollFade(element: HTMLElement | null, options: ScrollFadeOptions = {}) {
    const direction = useUiDirection()
    return scrollFadeMask(useScrollEdges(element, options), options.axis, direction)
}
