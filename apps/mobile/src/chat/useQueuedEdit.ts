import { editableText, queuedPreview } from '@rerun/contracts'

import type { useQueuedMessage } from './useQueuedMessage'

type QueuedEditOptions = {
    queue: ReturnType<typeof useQueuedMessage>
    busy: boolean
    // The words to change take the composer, as those of a sent message do.
    openInComposer: (text: string) => void
    // The composer gets back the draft it held before.
    restoreDraft: () => void
    // Lets the message first in line leave, whatever kept it there.
    release: () => void
}

/** A waiting message rewritten in the composer: it keeps its place, its files and the passage it quotes. */
export function useQueuedEdit({ queue, busy, openInComposer, restoreDraft, release }: QueuedEditOptions) {
    const { editingId } = queue
    const edited = editingId ? queue.queue.find(item => item.id === editingId) : undefined

    const start = (id: string) => {
        const item = queue.queue.find(waiting => waiting.id === id)
        const editable = item ? editableText(item.text) : null
        if (!editable) return
        openInComposer(editable.text)
        queue.startEdit(id)
    }

    const cancel = () => {
        queue.cancelEdit()
        restoreDraft()
    }

    // With no run to wait for, saving the message first in line sends it.
    const save = (text: string) => {
        const editable = edited ? editableText(edited.text) : null
        if (!edited || !editable || !text) return
        queue.saveEdit(edited.id, editable.rebuild(text))
        restoreDraft()
        if (edited.id === queue.queue[0]?.id && !busy) release()
    }

    const clear = () => {
        queue.clear()
        if (edited) cancel()
    }

    return { editingId, files: edited ? queuedPreview(edited.text).attachments : [], start, cancel, save, clear }
}
