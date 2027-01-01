import { messageCreatedAt, type TimedMessage } from './message-times.js'

// How long a chat waits for the question of a run started from another device or by a teammate, before it
// follows that run: the engine stores it once the run is prepared, most often within a few seconds, over a
// minute later when it summarises a long conversation first. A run carried on after a pause of its plan stores none.
export const QUESTION_QUICK_ATTEMPTS = 5
export const QUESTION_ATTEMPTS = 44
const QUICK_RETRY_MS = 600
const RETRY_MS = 3_000

export const questionRetryMs = (attempt: number): number => (attempt < QUESTION_QUICK_ATTEMPTS ? QUICK_RETRY_MS : RETRY_MS)

/** Whether a message is older than the run: a turn that failed left it unanswered, the run answers another one. */
export function writtenBefore(message: Pick<TimedMessage, 'metadata'> | undefined, startedAt: string | undefined): boolean {
    const createdAt = messageCreatedAt(message)
    return !!createdAt && !!startedAt && Date.parse(createdAt) < Date.parse(startedAt)
}

/**
 * Whether a run is past its preparation: its question is stored by then, or it has none. The turn of a Claude or
 * ChatGPT plan is a single step, counted once it is over: its calls tell before that.
 */
export function runUnderWay(run: { stepCount?: number; toolCallCount?: number } | null | undefined): boolean {
    return (run?.stepCount ?? 0) > 0 || (run?.toolCallCount ?? 0) > 0
}
