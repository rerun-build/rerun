import { engineTerminalSchema, type TerminalTarget } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { readSignedTicket } from '../lib/signed-ticket.js'
import { HUB_ROUTES, hubRead } from '../runtime/hub-fetch.js'

const TERMINAL_TICKET_AUDIENCE = 'terminal'
const ASK_TIMEOUT_MS = 10_000
// Longer than the hub lets a grant open anything.
const SPENT_FOR_MS = 10 * 60_000

// The grant a terminal ticket carries, null for any other ticket. The ticket alone opens nothing: a
// coworker of the machine can read the key that signs it, never the secret that signs the grant.
export function terminalGrantOf(raw: string | null | undefined, now: number = Date.now()): string | null {
    const claims = readSignedTicket(raw, now)
    return claims?.aud === TERMINAL_TICKET_AUDIENCE && typeof claims.grant === 'string' && claims.grant ? claims.grant : null
}

const spent = new Map<string, number>()

export function spendGrant(grant: string, now: number = Date.now()): boolean {
    for (const [known, until] of spent) if (until < now) spent.delete(known)
    if (spent.has(grant)) return false
    spent.set(grant, now + SPENT_FOR_MS)
    return true
}

type TerminalAccess = { state: 'allowed'; target: TerminalTarget; author: string } | { state: 'refused' } | { state: 'unanswered' }

export async function askTerminalAccess(grant: string, opening: boolean): Promise<TerminalAccess> {
    try {
        const asked = await hubRead(HUB_ROUTES.engineTerminal, { method: 'POST', body: JSON.stringify({ grant, opening }) }, { timeoutMs: ASK_TIMEOUT_MS }, async (res): Promise<TerminalAccess> => {
            if (!res.ok) throw new Error(`the hub answered ${res.status}`)
            const answer = engineTerminalSchema.parse(await res.json())
            return answer.allowed ? { state: 'allowed', target: answer.target, author: answer.author } : { state: 'refused' }
        })
        return asked?.value ?? { state: 'refused' }
    } catch (err) {
        logger.warn({ err }, 'the hub did not say whether a terminal may be open')
        return { state: 'unanswered' }
    }
}
