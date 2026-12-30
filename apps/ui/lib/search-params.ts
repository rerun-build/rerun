export type SearchValue = string | string[] | undefined

// The search of a page, as Next hands it: a key given twice comes as a list.
export type PageSearch = Record<string, SearchValue>

export const firstValue = (value: SearchValue) => (Array.isArray(value) ? value[0] : value)
