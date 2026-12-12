// The cache breakpoints move from one request to the next on purpose: only what the model reads counts.
export function withoutCacheMarkers(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutCacheMarkers)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'providerOptions').map(([key, inner]) => [key, withoutCacheMarkers(inner)]))
}
