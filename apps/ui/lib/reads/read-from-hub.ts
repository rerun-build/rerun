'use client'

import type { HubReadAnswer, HubReadArgs, HubReadLine, HubReadName } from '@/app/api/reads/reads'

import { asError, HubReadError } from './read-error'
import { withinReadLimit } from './time-limit'

// A read that takes more than an id (a path, a search, filters), beside `readBootPart` for the others.
// Rejects where the action it replaces would have thrown, with the code of the refusal, and when the hub
// has not answered within the limit.
export async function readFromHub<K extends HubReadName>(name: K, ...args: HubReadArgs<K>): Promise<HubReadAnswer<K>> {
    const line = await withinReadLimit(async signal => {
        const response = await fetch('/api/reads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, args }), cache: 'no-store', signal })
        if (!response.ok) throw new Error(`reads answered ${response.status}`)
        return (await response.json()) as HubReadLine
    }).catch((err: unknown) => {
        throw new HubReadError(name, 'generic', asError(err))
    })
    if ('error' in line) throw new HubReadError(name, line.error)
    return line.data as HubReadAnswer<K>
}
