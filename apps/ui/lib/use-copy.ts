'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const CONFIRMATION_MS = 1200

// Copy to the clipboard with the short "copied" confirmation the copy buttons share. The timer is
// cleared on unmount: a dialog closed right after a copy would otherwise set state on a dead node.
export function useCopy(confirmationMs = CONFIRMATION_MS): { copied: boolean; copy: (value: string) => void } {
    const [copied, setCopied] = useState(false)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current)
    }, [])

    const copy = useCallback((value: string) => {
        navigator.clipboard
            .writeText(value)
            .then(() => {
                setCopied(true)
                if (timer.current) clearTimeout(timer.current)
                timer.current = setTimeout(() => setCopied(false), confirmationMs)
            })
            .catch(() => {})
    }, [confirmationMs])

    return { copied, copy }
}
