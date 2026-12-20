'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Back from a detail, the list is where it was left; a card opened afresh starts at its top.
 * `scrolledBack` says the list comes back scrolled: its rows are all needed at once.
 */
export function useListScroll(listEl: HTMLDivElement | null, cardOpen: boolean) {
    const listScrollRef = useRef(0)

    useEffect(() => {
        if (!cardOpen) listScrollRef.current = 0
    }, [cardOpen])

    useLayoutEffect(() => {
        if (!listEl) return
        listEl.scrollTop = listScrollRef.current
        const onScroll = () => {
            listScrollRef.current = listEl.scrollTop
        }
        listEl.addEventListener('scroll', onScroll, { passive: true })
        return () => listEl.removeEventListener('scroll', onScroll)
    }, [listEl])

    return { scrolledBack: listScrollRef.current > 0 }
}
