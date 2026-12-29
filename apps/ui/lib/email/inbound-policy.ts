import type { CoworkerMailLevel } from '@rerun/contracts'
import { senderAllowed, type UnknownSenderPolicy } from '@/lib/email/coworker-senders'

// What a mail to a coworker's address does, by who sent it and how the address is set. At `open`, a
// member, or a sender the coworker's list allows, wakes it; anyone else waits for a person (`ask`) or
// is never read (`ignore`). At `strict` only the list wakes it, a member included, in a run that only
// reads (`readOnly`); anyone else is never read. At `off`, or with the workspace's mail turned off,
// nothing is. A From only counts once its own domain vouched for the mail (DMARC): anybody can write
// any From.

export type SenderDecision = { action: 'wake'; memberId: string | null; readOnly: boolean } | { action: 'hold' } | { action: 'drop'; reason: 'ignored' | 'automated' | 'self' | 'off' }

export type SenderFacts = {
    address: string
    verified: boolean
    memberId: string | null
    allowedSenders: readonly string[]
    unknownSenders: UnknownSenderPolicy
    level: CoworkerMailLevel
    workspaceReceives: boolean
    ownAddress: string
    headers: Readonly<Record<string, string>>
}

// An out-of-office, a bounce or a mailing list answering an answer would ping-pong with the coworker
// for as long as its quota lasts.
export function isAutomatedMail(headers: Readonly<Record<string, string>>): boolean {
    const autoSubmitted = headers['auto-submitted']?.trim().toLowerCase()
    if (autoSubmitted && autoSubmitted !== 'no') return true
    if (/^(bulk|junk|list|auto_reply)$/i.test(headers.precedence?.trim() ?? '')) return true
    if (headers['list-id'] || headers['list-unsubscribe']) return true
    if (headers['x-autoreply'] || headers['x-autorespond']) return true
    return false
}

export function decideSender(facts: SenderFacts): SenderDecision {
    if (!facts.workspaceReceives || facts.level === 'off') return { action: 'drop', reason: 'off' }
    if (facts.address.toLowerCase() === facts.ownAddress.toLowerCase()) return { action: 'drop', reason: 'self' }
    if (isAutomatedMail(facts.headers)) return { action: 'drop', reason: 'automated' }
    const strict = facts.level === 'strict'
    if (!strict && facts.verified && facts.memberId) return { action: 'wake', memberId: facts.memberId, readOnly: false }
    // A member listed at `strict` is still named, so their thread is theirs, but the run only reads.
    if (facts.verified && senderAllowed(facts.address, facts.allowedSenders)) return { action: 'wake', memberId: strict ? facts.memberId : null, readOnly: strict }
    return strict || facts.unknownSenders === 'ignore' ? { action: 'drop', reason: 'ignored' } : { action: 'hold' }
}
