import { type RefObject, useCallback, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import type { ComposerQueue } from '@/components/chat/ChatComposer'
import type { useForemanChat } from '@/components/foreman/useForemanChat'
import type { useQueuedMessage } from '@/hooks/useQueuedMessage'

type QueuedMessageState = ReturnType<typeof useQueuedMessage>

type ForemanComposerQueueOptions = Pick<QueuedMessageState, 'queue' | 'enqueue' | 'promote' | 'remove' | 'move' | 'clear' | 'editingId' | 'editDraftRef' | 'startEdit' | 'saveEdit' | 'cancelEdit'> &
    Pick<ReturnType<typeof useForemanChat>, 'activeRunId' | 'stopping' | 'stop' | 'dismissError'> & {
        busy: boolean
        restoredQueue: boolean
        restoredKey: string
        releasedRef: RefObject<string | null>
    }

/** The queue the Chief of Staff's composer shows, as `useCoworkerQueue` gives a coworker's. */
export function useForemanComposerQueue({ queue: items, enqueue, promote, remove, move, clear, editingId, editDraftRef, startEdit, saveEdit, cancelEdit, activeRunId, busy, stopping, stop, dismissError, restoredQueue, restoredKey, releasedRef }: ForemanComposerQueueOptions): ComposerQueue {
    const tChat = useTranslations('chat.agentChat')
    const queued = items[0] ?? null

    const sendNow = useCallback(
        async (target: { id: string } | { text: string }) => {
            if ('text' in target) enqueue(target.text, activeRunId, { front: true })
            else if (queued) promote(target.id)
            else return
            // A queue found at load that a draft kept out of the composer: the click lets it go.
            if (restoredQueue) releasedRef.current = restoredKey
            if (!(await stop())) toast.error(tChat('stopFailed'))
        },
        [queued, activeRunId, restoredQueue, restoredKey, releasedRef, enqueue, promote, stop, tChat]
    )

    // With no run to wait for, saving the message first in line sends it.
    const onSaveEdit = useCallback(
        (id: string, text: string) => {
            saveEdit(id, text)
            if (id !== queued?.id || busy) return
            if (restoredQueue) releasedRef.current = restoredKey
            dismissError()
        },
        [saveEdit, queued, busy, restoredQueue, restoredKey, releasedRef, dismissError]
    )

    return useMemo(
        () => ({
            items,
            pending: stopping,
            enqueue: (text: string, options?: { sendNow?: boolean }) => (options?.sendNow ? void sendNow({ text }) : enqueue(text, activeRunId)),
            onSendNow: (id: string) => void sendNow({ id }),
            onRemove: remove,
            onMove: move,
            onClear: clear,
            editingId,
            editDraftRef,
            onEdit: startEdit,
            onSaveEdit,
            onCancelEdit: cancelEdit,
        }),
        [items, stopping, activeRunId, enqueue, sendNow, remove, move, clear, editingId, editDraftRef, startEdit, onSaveEdit, cancelEdit]
    )
}
