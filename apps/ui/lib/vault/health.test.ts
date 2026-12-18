import { describe, expect, it } from 'vitest'

import { neverSignedIn, vaultHealthOf } from './health'

const oauth = { serverName: 'canva', url: 'https://api.canva.com/connect/v1/mcp' }

describe('neverSignedIn', () => {
    it('tells a sign-in never made from one that expired', () => {
        expect(neverSignedIn({ status: 'needs_auth', oauth, tokens: [] })).toBe(true)
        expect(neverSignedIn({ status: 'needs_auth', oauth, tokens: ['canva'] })).toBe(false)
    })

    it('says nothing of a connected entry nor of one with no browser sign-in', () => {
        expect(neverSignedIn({ status: 'active', oauth, tokens: [] })).toBe(false)
        expect(neverSignedIn({ status: 'needs_auth', tokens: [] })).toBe(false)
    })

    it('tells a Composio or managed app never signed in from one that lost its sign-in', () => {
        const composio = { toolkit: 'gmail', serverName: 'gmail' }
        expect(neverSignedIn({ status: 'needs_auth', tokens: [], composio })).toBe(true)
        expect(neverSignedIn({ status: 'needs_auth', tokens: [], composio: { ...composio, connectedAccountId: 'ca_1' } })).toBe(false)
        const managed = { provider: 'typeform', serverName: 'typeform' }
        expect(neverSignedIn({ status: 'needs_auth', tokens: [], managed })).toBe(true)
        expect(neverSignedIn({ status: 'needs_auth', tokens: [], managed: { ...managed, accountEmail: 'ada@atelier.fr' } })).toBe(false)
    })
})

describe('vaultHealthOf', () => {
    const entry = { status: 'needs_auth' as const, oauth, tokens: [] as string[], sharedWithAll: true, agentIds: [] }

    it('asks for a first sign-in rather than calling an entry never signed in signed out', () => {
        expect(vaultHealthOf(entry).block).toEqual({ stage: 'authorized', reason: 'signInRequired' })
        expect(vaultHealthOf({ ...entry, tokens: ['canva'] }).block).toEqual({ stage: 'authorized', reason: 'signedOut' })
    })
})
