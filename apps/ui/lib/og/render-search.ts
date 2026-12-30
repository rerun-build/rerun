import { firstValue, type PageSearch } from '@/lib/search-params'

// The search of a render page as the URLSearchParams its signed request is read from, first value of each key.
export function renderSearchParams(search: PageSearch): URLSearchParams {
    const params = new URLSearchParams()
    for (const [key, raw] of Object.entries(search)) {
        const value = firstValue(raw)
        if (value !== undefined) params.set(key, value)
    }
    return params
}
