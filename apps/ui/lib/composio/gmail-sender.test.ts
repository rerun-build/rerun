import { describe, expect, it } from 'vitest'

import { requestedGmailSender, unverifiedSenderMessage } from './gmail-sender'

// GMAIL_LIST_SEND_AS as Composio returns it, trimmed to the fields the hub reads.
const LISTING = {
    sendAs: [
        { sendAsEmail: 'hello@sprout.test', isPrimary: true, isDefault: true },
        { sendAsEmail: 'orders@sprout.test', verificationStatus: 'accepted' },
        { sendAsEmail: 'press@sprout.test', verificationStatus: 'pending' },
    ],
}

describe('requestedGmailSender', () => {
    it('reads from_email of GMAIL_SEND_EMAIL only', () => {
        expect(requestedGmailSender('GMAIL_SEND_EMAIL', { from_email: ' orders@sprout.test ' })).toBe('orders@sprout.test')
        expect(requestedGmailSender('GMAIL_CREATE_EMAIL_DRAFT', { from_email: 'orders@sprout.test' })).toBeUndefined()
    })

    it('names no sender when from_email is absent or blank', () => {
        expect(requestedGmailSender('GMAIL_SEND_EMAIL', {})).toBeUndefined()
        expect(requestedGmailSender('GMAIL_SEND_EMAIL', { from_email: '  ' })).toBeUndefined()
    })
})

describe('unverifiedSenderMessage', () => {
    it('accepts the main address and a verified alias, whatever their case or display name', () => {
        expect(unverifiedSenderMessage(LISTING, 'hello@sprout.test')).toBeNull()
        expect(unverifiedSenderMessage(LISTING, 'Orders@Sprout.test')).toBeNull()
        expect(unverifiedSenderMessage(LISTING, 'Sprout Orders <orders@sprout.test>')).toBeNull()
    })

    it('refuses an alias still pending, and names the addresses that can send', () => {
        expect(unverifiedSenderMessage(LISTING, 'press@sprout.test')).toBe(
            '"press@sprout.test" is not a verified "Send mail as" address of this Gmail account, so nothing was sent. Send from one of: hello@sprout.test, orders@sprout.test. A new address is added and verified in Gmail settings, under Accounts, "Send mail as".',
        )
    })

    it('refuses an address the account does not list', () => {
        expect(unverifiedSenderMessage(LISTING, 'ceo@elsewhere.test')).toContain('"ceo@elsewhere.test" is not a verified')
    })

    it('reads a listing wrapped in response_data', () => {
        expect(unverifiedSenderMessage({ response_data: LISTING }, 'press@sprout.test')).toContain('is not a verified')
    })

    it('refuses nothing when the listing cannot be read', () => {
        expect(unverifiedSenderMessage({ unexpected: true }, 'anyone@sprout.test')).toBeNull()
        expect(unverifiedSenderMessage(null, 'anyone@sprout.test')).toBeNull()
    })
})
