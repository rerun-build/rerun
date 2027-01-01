'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const CONFIRMATION_MS = 1200

// A text still on its way (a link published first) is handed to the clipboard as a promise, in the
// click itself: Safari, and Chrome after a few seconds, refuse a write once the gesture is spent.
export function writeClipboard(value: string | Promise<string>): Promise<void> {
    if (typeof value === 'string') return navigator.clipboard.writeText(value)
    if (typeof ClipboardItem === 'undefined') return value.then(text => navigator.clipboard.writeText(text))
    const blob = value.then(text => new Blob([text], { type: 'text/plain' }))
    // Both are awaited: a write refused before reading the text would leave its failure to nobody.
    return Promise.all([navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]), blob]).then(() => {})
}

// Copy to the clipboard with the short "copied" confirmation the copy buttons share, and say whether
// it went through. The timer is cleared on unmount: a dialog closed right after a copy would otherwise
// set state on a dead node.
export function useCopy(confirmationMs = CONFIRMATION_MS): { copied: boolean; copy: (value: string | Promise<string>) => Promise<boolean> } {
    const [copied, setCopied] = useState(false)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current)
    }, [])

    const copy = useCallback(
        (value: string | Promise<string>) =>
            writeClipboard(value).then(
                () => {
                    setCopied(true)
                    if (timer.current) clearTimeout(timer.current)
                    timer.current = setTimeout(() => setCopied(false), confirmationMs)
                    return true
                },
                () => false
            ),
        [confirmationMs]
    )

    return { copied, copy }
}
