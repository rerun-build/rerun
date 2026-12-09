import { isRecord } from '@rerun/contracts'
import { addressOf } from '@/lib/email/sender'

// Gmail never refuses a From it cannot send as: it swaps in the main address and sends anyway. So the
// hub checks the address GMAIL_SEND_EMAIL is given against the account's "Send mail as" list first,
// and the coworker hears which addresses it may use instead of a mail leaving from the wrong one.

export const GMAIL_LIST_SEND_AS = 'GMAIL_LIST_SEND_AS'

export function requestedGmailSender(tool: string, args: Record<string, unknown>): string | undefined {
    if (tool !== 'GMAIL_SEND_EMAIL' || typeof args.from_email !== 'string') return undefined
    return args.from_email.trim() || undefined
}

function sendAsEntries(listing: unknown): Record<string, unknown>[] {
    const holder = isRecord(listing) && isRecord(listing.response_data) ? listing.response_data : listing
    const entries = isRecord(holder) ? holder.sendAs : undefined
    return Array.isArray(entries) ? entries.filter(isRecord) : []
}

// The main address has no verification status of its own; an alias can only send once accepted.
// A listing the hub cannot read refuses nothing: Gmail's own fallback is better than a blocked send.
export function unverifiedSenderMessage(listing: unknown, sender: string): string | null {
    const entries = sendAsEntries(listing)
    if (entries.length === 0) return null
    const verified = entries
        .filter(entry => entry.isPrimary === true || entry.verificationStatus === 'accepted')
        .map(entry => entry.sendAsEmail)
        .filter((email): email is string => typeof email === 'string' && email.length > 0)
    const address = addressOf(sender).trim().toLowerCase()
    if (verified.some(email => email.toLowerCase() === address)) return null
    return `"${sender}" is not a verified "Send mail as" address of this Gmail account, so nothing was sent. Send from one of: ${verified.join(', ')}. A new address is added and verified in Gmail settings, under Accounts, "Send mail as".`
}
