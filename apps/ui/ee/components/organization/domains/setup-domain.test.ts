import { describe, expect, it } from 'vitest'

import type { ConsoleDomain } from '../types'
import { emailSetupOf, leadingDomain, setupOf, setupStatusOf } from './setup-domain'

const domain = (id: string, overrides: Partial<ConsoleDomain> = {}): ConsoleDomain => ({ id, hostname: `${id}.acme.test`, status: 'pending', problem: null, failing: false, error: null, records: [], lastCheckedAt: null, ...overrides })

const LIVE = domain('live', { status: 'active' })
const LOST = domain('lost', { status: 'active', problem: 'elsewhere', error: 'It points elsewhere.' })
const WAITING = domain('waiting')

describe('what is said of a domain', () => {
    it.each([
        ['one just added', WAITING, 'pending'],
        ['one whose records are wrong', domain('a', { status: 'error', problem: 'elsewhere' }), 'fix'],
        ['one whose DNS did not answer', domain('a', { status: 'error', problem: 'lookupFailed' }), 'failed'],
        ['one another account verified', domain('a', { status: 'error', problem: 'taken' }), 'taken'],
        ['one being served', LIVE, 'live'],
        ['one still served whose DNS left', LOST, 'fix'],
        ['one being served whose DNS did not answer once', domain('a', { status: 'active', problem: 'lookupFailed' }), 'live'],
        ['one already seen elsewhere whose DNS does not answer any more', domain('a', { status: 'active', problem: 'lookupFailed', failing: true }), 'fix'],
    ] as const)('%s', (_, given, status) => {
        expect(setupStatusOf(setupOf(given), false)).toBe(status)
    })

    it('says it is checking over anything known before', () => {
        expect(setupStatusOf(setupOf(LOST), true)).toBe('checking')
    })

    it('takes a mail domain for live once it is verified', () => {
        const mail = { domain: 'mail.acme.test', address: 'hey@mail.acme.test', problem: null, error: null, records: [], lastCheckedAt: null }
        expect(setupStatusOf(emailSetupOf({ ...mail, status: 'verified' }), false)).toBe('live')
        expect(setupStatusOf(emailSetupOf({ ...mail, status: 'error', problem: 'records' }), false)).toBe('fix')
    })
})

describe('the domain the page leads with', () => {
    it('is the one being served, then the one that stopped, then the one being set up', () => {
        expect(leadingDomain([WAITING, LOST, LIVE])).toBe(LIVE)
        expect(leadingDomain([WAITING, LOST])).toBe(LOST)
        expect(leadingDomain([WAITING])).toBe(WAITING)
        expect(leadingDomain([])).toBeNull()
    })
})
