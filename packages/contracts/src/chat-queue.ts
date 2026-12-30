import { appendAttachmentsRef, attachmentDisplayName, buildAttachmentsRef, parseAttachments } from './chat-attachments.js'
import { parseQuote, prependQuote, quotePreview, stripQuote, type MessageQuote } from './chat-quote.js'
import { stripVoiceMarker } from './voice.js'

/**
 * A message the user wrote while a run was still holding the conversation. It waits in the
 * composer until the run ends, then leaves on its own.
 *
 * `text` is the finished message, attachments marker included, exactly what would have been sent.
 * `behindRunId` is the run that was in flight when it was queued: a reload only keeps the message
 * waiting if that same run is still going, so a tab reopened days later never fires it off.
 */
export type QueuedMessage = {
    id: string
    text: string
    createdAt: number
    behindRunId: string | null
}

export function parseQueued(raw: string | null): QueuedMessage | null {
    if (!raw) return null

    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        return null
    }

    if (typeof parsed !== 'object' || parsed === null) return null
    const { id, text, createdAt, behindRunId } = parsed as Record<string, unknown>
    if (typeof id !== 'string' || !id) return null
    if (typeof text !== 'string' || !text.trim()) return null
    if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) return null
    if (behindRunId !== null && typeof behindRunId !== 'string') return null

    return { id, text, createdAt, behindRunId }
}

/**
 * The messages waiting behind the run in flight, in the order they will leave. Reads the single
 * object an older build stored as a queue of one.
 */
export function parseQueue(raw: string | null): QueuedMessage[] {
    if (!raw) return []

    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        return []
    }

    if (!Array.isArray(parsed)) {
        const single = parseQueued(raw)
        return single ? [single] : []
    }
    return parsed.flatMap(item => {
        const valid = parseQueued(JSON.stringify(item))
        return valid ? [valid] : []
    })
}

/** What the pill shows: the prose without its markers, and the display names of the files. */
export function queuedPreview(text: string): { text: string; attachments: string[] } {
    const quoted = parseQuote(text)
    if (quoted && !quoted.text.trim()) return { text: quotePreview(quoted.quote.text), attachments: [] }
    const attachments = parseAttachments(stripQuote(text))
    return {
        text: stripVoiceMarker(attachments?.text ?? stripQuote(text)),
        attachments: attachments?.paths.map(attachmentDisplayName) ?? [],
    }
}

export function shouldKeepQueued(queued: QueuedMessage, activeRunId: string | null): boolean {
    return queued.behindRunId !== null && queued.behindRunId === activeRunId
}

export function shouldKeepQueue(queue: readonly QueuedMessage[], activeRunId: string | null): boolean {
    return queue.some(queued => shouldKeepQueued(queued, activeRunId))
}

/**
 * The queue with `id` moved to the place `toId` holds, the others shifting by one: a line dragged up
 * or down the strip. The ids are looked up in the queue as stored, which may hold a message another
 * tab added since the strip was drawn; an id that is no longer there leaves the queue as it is.
 */
export function moveQueued<T extends { id: string }>(queue: readonly T[], id: string, toId: string): T[] {
    const from = queue.findIndex(item => item.id === id)
    const to = queue.findIndex(item => item.id === toId)
    if (from === -1 || to === -1 || from === to) return [...queue]
    const next = queue.filter(item => item.id !== id)
    next.splice(to, 0, queue[from] as T)
    return next
}

/** The queue with other words in `id`, which keeps its place. Unchanged when it is no longer there. */
export function rewriteQueued<T extends { id: string; text: string }>(queue: readonly T[], id: string, text: string): T[] {
    return queue.map(item => (item.id === id ? { ...item, text } : item))
}

/** The queue with one more message: last in line, or first when it has to leave next. */
export function enqueueQueued<T>(queue: readonly T[], item: T, front = false): T[] {
    return front ? [item, ...queue] : [...queue, item]
}

/** The queue with `id` first in line. Unchanged when it is no longer there. */
export function promoteQueued<T extends { id: string }>(queue: T[], id: string): T[] {
    const item = queue.find(entry => entry.id === id)
    return item ? [item, ...queue.filter(entry => entry.id !== id)] : queue
}

/**
 * The queue waiting behind `behindRunId`: once the first message has started its own run, the others
 * wait behind that one, and a reload during it has to find them still waiting. The same array when
 * they all do already.
 */
export function rebindQueue(queue: QueuedMessage[], behindRunId: string): QueuedMessage[] {
    return queue.every(item => item.behindRunId === behindRunId) ? queue : queue.map(item => ({ ...item, behindRunId }))
}

/**
 * A queue found waiting once its run is over, as one draft for the composer: the words of each
 * message in order, every attachment under a single marker, and the first passage quoted.
 */
export function mergeQueued(queue: readonly QueuedMessage[]): string {
    let quote: MessageQuote | null = null
    const paragraphs: string[] = []
    const paths: string[] = []
    for (const { text } of queue) {
        const quoted = parseQuote(text)
        if (quoted && !quote) quote = quoted.quote
        const attachments = parseAttachments(stripQuote(text))
        const prose = stripVoiceMarker(attachments?.text ?? stripQuote(text))
        if (prose) paragraphs.push(prose)
        for (const path of attachments?.paths ?? []) if (!paths.includes(path)) paths.push(path)
    }
    const body = paragraphs.join('\n\n')
    return prependQuote(paths.length > 0 ? appendAttachmentsRef(body, buildAttachmentsRef(paths)) : body, quote)
}

/** Whether the conversation is free enough for the waiting message to leave. */
export function shouldFlush(input: { queued: QueuedMessage | null; busy: boolean; uploading: boolean; status: string; hasError: boolean }): boolean {
    if (!input.queued) return false
    // `status` covers this tab's own stream, `busy` covers a run held elsewhere (session status,
    // reconnection). A run that ended on an error is left alone: sending again would burn the same
    // limit and bury the notice explaining why.
    if (input.busy || input.uploading || input.hasError) return false
    return input.status === 'ready'
}
