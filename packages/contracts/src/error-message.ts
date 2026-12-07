// What an error says, for a log line, a report or an answer: the message of an Error, otherwise the
// value as text, or the fallback a caller gives for that case. The engine's `errorMessageOf` is
// another reading, for a failed run: it keeps the "Error:" prefix and reads provider error objects.
export function errorMessage(error: unknown, fallback?: string): string {
    if (error instanceof Error) return error.message
    return fallback ?? String(error)
}
