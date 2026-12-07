import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { createPkce, pkceChallenge } from './pkce'

describe('createPkce', () => {
    it('derives the challenge as the url-safe sha256 of the verifier', () => {
        const { verifier, challenge, state } = createPkce()
        expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
        expect(`${verifier}${state}`).toMatch(/^[A-Za-z0-9_-]+$/)
    })

    it('makes a fresh verifier and state on every call', () => {
        const a = createPkce()
        const b = createPkce()
        expect(a.verifier).not.toBe(b.verifier)
        expect(a.state).not.toBe(b.state)
        expect(a.challenge).not.toBe(a.verifier)
    })

    it('gives a 43-character verifier and a state of the length asked', () => {
        expect(createPkce().verifier).toHaveLength(43)
        expect(createPkce().state).toHaveLength(32)
        expect(createPkce({ stateBytes: 32 }).state).toHaveLength(43)
    })
})

describe('pkceChallenge', () => {
    it('matches the S256 example of RFC 7636', () => {
        expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
    })
})
