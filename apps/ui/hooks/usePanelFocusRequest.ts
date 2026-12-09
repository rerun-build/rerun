'use client'

import { useEffect, useRef, useState } from 'react'

// An item opened from elsewhere (a chat divider, a notification) lands on its editor on the render
// that carries the request, which is then handed back so a later visit opens on the list.
export function usePanelFocusRequest(focusSlug: string | null | undefined, onFocusConsumed: (() => void) | undefined, onFocus: (slug: string) => void) {
    const requestedFocus = focusSlug ?? null
    const [openedFocus, setOpenedFocus] = useState<string | null>(null)
    if (requestedFocus !== openedFocus) {
        setOpenedFocus(requestedFocus)
        if (requestedFocus) onFocus(requestedFocus)
    }
    // In a ref: the callback may come inline, and in the deps it would clear the request each render.
    const consumeFocusRef = useRef(onFocusConsumed)
    useEffect(() => {
        consumeFocusRef.current = onFocusConsumed
    })
    useEffect(() => {
        if (requestedFocus) consumeFocusRef.current?.()
    }, [requestedFocus])
}
