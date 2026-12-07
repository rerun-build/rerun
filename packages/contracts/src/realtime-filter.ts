// Supabase Realtime takes at most this many values in an `in` filter.
const REALTIME_IN_FILTER_MAX = 100

/**
 * The `in` filters that name a list of values to Realtime: one for a short list, several for a longer
 * one, none for an empty list. A subscription without any filter has every write of its table checked
 * against the subscriber's access, in every workspace.
 */
export function realtimeInFilters(column: string, values: readonly string[]): string[] {
    const sorted = [...new Set(values)].sort()
    const filters: string[] = []
    for (let start = 0; start < sorted.length; start += REALTIME_IN_FILTER_MAX) filters.push(`${column}=in.(${sorted.slice(start, start + REALTIME_IN_FILTER_MAX).join(',')})`)
    return filters
}
