import { type KeyboardEvent, useCallback, useRef } from 'react'

import type { ComposerQueue } from '@/components/chat/ChatComposer'
import { useEnterKey } from '@/lib/chat/enter-key'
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
 * leaves, unless it is being rewritten. Enter alone still queues. Outside a run, ⌘↵ stays Enter. Where Enter starts a new line, ⌘↵ is
 * the one key that sends, so it queues like Enter would, and sending now is left to the queued strip.
 */
export function useSendNowKey({ busy, queue, sideMode }: SendNowKeyOptions) {
    const enterKey = useEnterKey()
    // Armed for the submit ⌘↵ lets Enter start, which reads it in the same keydown.
    const armedRef = useRef(false)

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, hasContent: boolean) => {
        if (event.defaultPrevented || enterKey === 'newline' || !busy || !queue || sideMode || !isSendNowKey(event)) return
        if (hasContent && !queue.pending) {
            armedRef.current = true
            queueMicrotask(() => {
                armedRef.current = false
            })
            return
        }
        event.preventDefault()
        const first = queue.items[0]
        if (first && first.id !== queue.editingId && !queue.pending) queue.onSendNow(first.id)
    }

    const take = useCallback(() => {
        const armed = armedRef.current
        armedRef.current = false
        return armed
    }, [])

    return { onKeyDown, take }
}
