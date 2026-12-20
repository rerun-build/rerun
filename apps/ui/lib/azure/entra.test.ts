import { NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { armTokenOf, withArmToken, withoutArmToken } from './entra'

const OWNER = { workspaceId: 7, userId: 'user-1' }

function jarOf(res: NextResponse): (name: string) => string | undefined {
    return name => res.cookies.get(name)?.value || undefined
}

beforeEach(() => {
    vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
})

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('the ARM token of a Microsoft sign-in', () => {
    it('is cut into cookies a browser keeps, and read back whole', () => {
        // An admin in a hundred groups: the token alone is past what one cookie holds.
        const token = `eyJ0eXAiOiJKV1Qi.${'g'.repeat(6000)}.sig`
        const res = withArmToken(NextResponse.json({}), OWNER, token, Date.now() + 3600_000)
        const pieces = res.cookies.getAll().filter(cookie => cookie.value)
        expect(pieces.length).toBe(3)
        for (const piece of pieces) expect(piece.value.length).toBeLessThan(4000)
        expect(armTokenOf(jarOf(res), OWNER)).toBe(token)
    })

    it('is refused at the sign-in when it would not fit in the headers a request may carry', () => {
        const token = `eyJ0eXAiOiJKV1Qi.${'g'.repeat(9000)}.sig`
        expect(() => withArmToken(NextResponse.json({}), OWNER, token, Date.now() + 3600_000)).toThrow(expect.objectContaining({ code: 'azureSignInFailed' }))
    })

    it('belongs to the person and the workspace that signed in', () => {
        const res = withArmToken(NextResponse.json({}), OWNER, 'short-token', undefined)
        expect(() => armTokenOf(jarOf(res), { ...OWNER, userId: 'someone-else' })).toThrow(expect.objectContaining({ code: 'azureSignInExpired' }))
    })

    it('is gone once the set-up is over', () => {
        const res = withoutArmToken(withArmToken(NextResponse.json({}), OWNER, 'short-token', undefined))
        expect(() => armTokenOf(jarOf(res), OWNER)).toThrow(expect.objectContaining({ code: 'azureSignInExpired' }))
    })
})
