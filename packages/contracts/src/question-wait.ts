// How long a chat waits for the question of a run started from another device or by a teammate, before it
// follows that run: the engine stores it once the run is prepared, most often within a few seconds. A run
// carried on after a pause of its plan stores none.
export const QUESTION_QUICK_ATTEMPTS = 5
export const QUESTION_ATTEMPTS = 14
const QUICK_RETRY_MS = 600
const RETRY_MS = 3_000

export const questionRetryMs = (attempt: number): number => (attempt < QUESTION_QUICK_ATTEMPTS ? QUICK_RETRY_MS : RETRY_MS)
