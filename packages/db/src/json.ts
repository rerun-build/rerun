import type { Json } from './database.types'

// The value written to a jsonb column. `Json` has an index signature that a typed interface never
// matches, even when every field of it is plain data; supabase-js sends the value through
// JSON.stringify, so it only has to hold plain data (no function, no class instance).
export function toJson(value: object | string | number | boolean | null): Json {
    return value as Json
}
