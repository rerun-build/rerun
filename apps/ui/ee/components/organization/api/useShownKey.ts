import { useState } from 'react'

export type CreatedKey = { id: string; key: string }

// The whole key of the one just created, which only this page holds: gone once it is revoked. `keys` may be read a
// moment after it was created, so one that was never listed yet still shows.
export function useShownKey(keys: readonly { id: string }[] | undefined): [string | null, (created: CreatedKey) => void] {
    const [created, setCreated] = useState<CreatedKey | null>(null)
    const [listedId, setListedId] = useState<string | null>(null)
    const listed = created !== null && !!keys?.some(({ id }) => id === created.id)
    if (listed && listedId !== created.id) setListedId(created.id)
    const revoked = created !== null && !listed && listedId === created.id
    return [created && !revoked ? created.key : null, setCreated]
}
