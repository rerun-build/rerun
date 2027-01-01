// The value a JSON text holds, null for a text that is not JSON.
export function jsonOrNull(text: string): unknown {
    try {
        return JSON.parse(text) as unknown
    } catch {
        return null
    }
}
