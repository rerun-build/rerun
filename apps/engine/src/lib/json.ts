export function parseJsonOr<Fallback>(text: string, fallback: Fallback): unknown {
    try {
        return JSON.parse(text)
    } catch {
        return fallback
    }
}

// Several models send an array argument serialised as a JSON string: read it back, and keep
// whatever does not parse as it came.
export function decodeJsonString(value: unknown): unknown {
    return typeof value === 'string' ? parseJsonOr(value, value) : value
}
