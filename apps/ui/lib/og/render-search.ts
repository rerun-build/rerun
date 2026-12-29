type SearchValue = string | string[] | undefined

export type RenderSearch = { [key: string]: SearchValue }

export const firstValue = (value: SearchValue) => (Array.isArray(value) ? value[0] : value)

// The search of a render page as the URLSearchParams its signed request is read from, first value of each key.
export function renderSearchParams(search: RenderSearch): URLSearchParams {
    const params = new URLSearchParams()
    for (const [key, raw] of Object.entries(search)) {
        const value = firstValue(raw)
        if (value !== undefined) params.set(key, value)
    }
    return params
}
