'use client'

import { useEffect } from 'react'

import { useForemanStore } from '@/stores/foreman.store'

// The orb at the head of the column is decorative: Escape and the header button are the only
// two exits. Opening an agent only sets the column back (BoardChatSplit): it returns when its
// sheet closes. An Escape typed in a dialog opened on top (the account, the checkout) closes the
// dialog, not the column it was opened from.
export function useForemanEscapeClose(open: boolean | null) {
    useEffect(() => {
        if (!open) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || (event.target instanceof Element && event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]'))) return
            useForemanStore.getState().close()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [open])
}
