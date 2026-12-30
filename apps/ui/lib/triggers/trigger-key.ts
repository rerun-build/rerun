import { createHash } from 'node:crypto'

// What is kept of a webhook address while its workspace sleeps and no engine is there to check it:
// enough to recognise the address, never enough to call it. Without it, anyone could wake a machine by
// guessing the number in a Chief of Staff's address.
export function triggerKey(engineAgentId: string, slug: string, token: string): string {
    return createHash('sha256').update(`${engineAgentId}/${slug}/${token}`).digest('hex')
}
