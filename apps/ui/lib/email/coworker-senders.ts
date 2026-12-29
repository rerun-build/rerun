import { EMAIL_SHAPE, type CoworkerMailLevel } from '@rerun/contracts'

// Who may write to a coworker's address without asking, besides the workspace's members: outside
// addresses, or whole domains written `@company.com`. Shared by the popover, the server action that
// saves the list and the inbound webhook that reads it.

export type UnknownSenderPolicy = 'ask' | 'ignore'

// `allowedSenders` are the outside addresses, or whole domains written `@company.com`, whose mail is
// read without asking; at the `open` level a member of the workspace may write too, and anyone else
// waits or is never read as `unknownSenders` says. `senderName` signs what it sends, null for the
// coworker's own name.
export type CoworkerEmailSettings = { address: string; senderName: string | null; allowedSenders: string[]; unknownSenders: UnknownSenderPolicy; level: CoworkerMailLevel }

// As a member reads it: the coworker's own settings, and whether its workspace receives mail at all.
export type CoworkerEmailState = CoworkerEmailSettings & { workspaceReceives: boolean }

export const UNKNOWN_SENDER_POLICIES: readonly UnknownSenderPolicy[] = ['ask', 'ignore']

const MAX_ALLOWED_SENDERS = 50

const DOMAIN = /^@[^\s@][^\s@.]*\.[^\s@]+$/
const MAX_SENDER_LENGTH = 254

export type SenderCheck = { ok: true; sender: string } | { ok: false; reason: 'invalid' | 'duplicate' }

export function checkSender(input: string, allowed: readonly string[]): SenderCheck {
    const sender = input.trim().toLowerCase()
    if (sender.length > MAX_SENDER_LENGTH || (!EMAIL_SHAPE.test(sender) && !DOMAIN.test(sender))) return { ok: false, reason: 'invalid' }
    if (allowed.includes(sender)) return { ok: false, reason: 'duplicate' }
    return { ok: true, sender }
}

// The list as it is saved: every entry valid, each once, within the cap. Null when one is not.
export function normalizeSenders(input: readonly string[]): string[] | null {
    if (input.length > MAX_ALLOWED_SENDERS) return null
    const kept: string[] = []
    for (const entry of input) {
        const check = checkSender(entry, kept)
        if (!check.ok) return null
        kept.push(check.sender)
    }
    return kept
}

export function isUnknownSenderPolicy(value: unknown): value is UnknownSenderPolicy {
    return UNKNOWN_SENDER_POLICIES.includes(value as UnknownSenderPolicy)
}

export function senderAllowed(address: string, allowed: readonly string[]): boolean {
    const sender = address.trim().toLowerCase()
    const domain = sender.slice(sender.lastIndexOf('@'))
    return allowed.includes(sender) || allowed.includes(domain)
}
