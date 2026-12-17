import { type KeyboardEvent, useCallback, useRef } from 'react'

import type { ComposerQueue } from '@/components/chat/ChatComposer'
import { isSendNowKey } from '@/lib/chat/queued-message'

type SendNowKeyOptions = {
    busy: boolean
    queue: ComposerQueue | undefined
    /** A question on the side never stops the run: there, ⌘↵ is Enter. */
    sideMode: boolean
}

/**
 * ⌘↵ (Ctrl+↵ elsewhere) during a run sends now, as the arrow of the queued strip does: what is written
 * goes first in line and the run stops for it, and with nothing written the first message in line
 * leaves. Enter alone still queues. Outside a run, ⌘↵ stays Enter.
 */
export function useSendNowKey({ busy, queue, sideMode }: SendNowKeyOptions) {
    // Armed for the submit ⌘↵ lets Enter start, which reads it in the same keydown.
    const armedRef = useRef(false)

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, hasContent: boolean) => {
        if (event.defaultPrevented || !busy || !queue || sideMode || !isSendNowKey(event)) return
        if (hasContent && !queue.pending) {
            armedRef.current = true
            queueMicrotask(() => {
                armedRef.current = false
            })
            return
        }
        event.preventDefault()
        const first = queue.items[0]
        if (first && !queue.pending) queue.onSendNow(first.id)
    }

    const take = useCallback(() => {
        const armed = armedRef.current
        armedRef.current = false
        return armed
    }, [])

    return { onKeyDown, take }
}
