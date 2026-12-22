export type RenderSearch = { [key: string]: string | string[] | undefined }

// The search of a render page as the URLSearchParams its signed request is read from, first value of each key.
export function renderSearchParams(search: RenderSearch): URLSearchParams {
    const params = new URLSearchParams()
    for (const [key, raw] of Object.entries(search)) {
        const value = Array.isArray(raw) ? raw[0] : raw
        if (value !== undefined) params.set(key, value)
    }
    return params
}
