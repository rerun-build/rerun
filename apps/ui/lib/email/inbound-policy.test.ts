import { describe, expect, it } from 'vitest'

import { checkSender, normalizeSenders, senderAllowed } from './coworker-senders'
import { decideSender, isAutomatedMail, type SenderFacts } from './inbound-policy'

const facts = (over: Partial<SenderFacts> = {}): SenderFacts => ({
    address: 'paul@client.com',
    verified: true,
    memberId: null,
    allowedSenders: [],
    unknownSenders: 'ask',
    level: 'open',
    workspaceReceives: true,
    ownAddress: 'nora.k7f2@rerun.email',
    headers: {},
    ...over,
})

describe('decideSender', () => {
    it('wakes the coworker for a member whose domain vouched for the mail', () => {
        expect(decideSender(facts({ memberId: 'user-1' }))).toEqual({ action: 'wake', memberId: 'user-1', readOnly: false })
    })

    it('wakes it for an allowed address or a whole allowed domain', () => {
        expect(decideSender(facts({ allowedSenders: ['paul@client.com'] }))).toEqual({ action: 'wake', memberId: null, readOnly: false })
        expect(decideSender(facts({ allowedSenders: ['@client.com'] }))).toEqual({ action: 'wake', memberId: null, readOnly: false })
    })

    it('never trusts a From its domain did not vouch for, even a member', () => {
        expect(decideSender(facts({ verified: false, memberId: 'user-1' }))).toEqual({ action: 'hold' })
        expect(decideSender(facts({ verified: false, allowedSenders: ['@client.com'], unknownSenders: 'ignore' }))).toEqual({ action: 'drop', reason: 'ignored' })
    })

    it('holds a stranger in ask mode and drops one in ignore mode', () => {
        expect(decideSender(facts())).toEqual({ action: 'hold' })
        expect(decideSender(facts({ unknownSenders: 'ignore' }))).toEqual({ action: 'drop', reason: 'ignored' })
    })

    it('at strict, wakes only the listed addresses, a member included, in a run that only reads', () => {
        const strict = (over: Partial<SenderFacts>) => decideSender(facts({ level: 'strict', ...over }))
        expect(strict({ allowedSenders: ['paul@client.com'] })).toEqual({ action: 'wake', memberId: null, readOnly: true })
        expect(strict({ allowedSenders: ['@client.com'], memberId: 'user-1' })).toEqual({ action: 'wake', memberId: 'user-1', readOnly: true })
        expect(strict({ memberId: 'user-1' })).toEqual({ action: 'drop', reason: 'ignored' })
        expect(strict({ unknownSenders: 'ask' })).toEqual({ action: 'drop', reason: 'ignored' })
        expect(strict({ verified: false, allowedSenders: ['paul@client.com'] })).toEqual({ action: 'drop', reason: 'ignored' })
    })

    it('reads nothing at off, nor anything once the workspace turned mail off', () => {
        expect(decideSender(facts({ level: 'off', memberId: 'user-1' }))).toEqual({ action: 'drop', reason: 'off' })
        expect(decideSender(facts({ level: 'off', allowedSenders: ['paul@client.com'] }))).toEqual({ action: 'drop', reason: 'off' })
        expect(decideSender(facts({ workspaceReceives: false, memberId: 'user-1' }))).toEqual({ action: 'drop', reason: 'off' })
        expect(decideSender(facts({ workspaceReceives: false, level: 'strict', allowedSenders: ['paul@client.com'] }))).toEqual({ action: 'drop', reason: 'off' })
    })

    it('drops its own mail and automated answers, whoever sent them', () => {
        expect(decideSender(facts({ address: 'Nora.K7F2@rerun.email', memberId: 'user-1' }))).toEqual({ action: 'drop', reason: 'self' })
        expect(decideSender(facts({ memberId: 'user-1', headers: { 'auto-submitted': 'auto-replied' } }))).toEqual({ action: 'drop', reason: 'automated' })
    })
})

describe('isAutomatedMail', () => {
    it('knows an out-of-office, a bulk mail and a mailing list', () => {
        expect(isAutomatedMail({ 'auto-submitted': 'no' })).toBe(false)
        expect(isAutomatedMail({ precedence: 'bulk' })).toBe(true)
        expect(isAutomatedMail({ 'list-id': '<team.lists.example.com>' })).toBe(true)
        expect(isAutomatedMail({})).toBe(false)
    })
})

describe('the allowed senders', () => {
    it('takes an address or a domain, lowercased, once', () => {
        expect(checkSender(' Jane@Partner.io ', [])).toEqual({ ok: true, sender: 'jane@partner.io' })
        expect(checkSender('@clientco.com', [])).toEqual({ ok: true, sender: '@clientco.com' })
        expect(checkSender('jane@partner.io', ['jane@partner.io'])).toEqual({ ok: false, reason: 'duplicate' })
        expect(checkSender('clientco.com', [])).toEqual({ ok: false, reason: 'invalid' })
    })

    it('refuses a saved list with an invalid entry, a duplicate or too many entries', () => {
        expect(normalizeSenders(['A@b.co', '@c.co'])).toEqual(['a@b.co', '@c.co'])
        expect(normalizeSenders(['a@b.co', 'a@b.co'])).toBeNull()
        expect(normalizeSenders(['nope'])).toBeNull()
        expect(normalizeSenders(Array.from({ length: 51 }, (_, i) => `p${i}@b.co`))).toBeNull()
    })

    it('matches an address by itself or by its domain, never by a domain that only ends the same', () => {
        expect(senderAllowed('Paul@Client.com', ['@client.com'])).toBe(true)
        expect(senderAllowed('paul@evilclient.com', ['@client.com'])).toBe(false)
    })
})
