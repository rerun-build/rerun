import { fakeSupabase, writeMethodOf, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { createHash, randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { claimSignIn, holdsParkedSignIn, parkSignIn, purgeExpiredGrants, SIGN_IN_EXPIRED } from './pending-grant'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const COMPOSIO = { kind: 'composio', key: 'item-1', connectedAccountId: 'ca_1' }
const MANAGED = { kind: 'managed', key: 'item-1', provider: 'typeform', serverName: 'typeform', token: { accessToken: 'at' } }
const ABANDONED = { workspaceId: 7, itemId: 'item-1', connectedAccountId: 'ca_1' }
const CLAIMANT = { agentId: '', workspaceId: 7, userId: 'user-1' }

// Built here rather than with the hub's helper: the test reads the stored format itself, a claim
// `<row><secret>`, the secret its last 22 characters, whose row keeps only the SHA-256 of the secret.
function drawnClaim(jti: string): { claim: string; claimHash: string } {
    const secret = randomBytes(16).toString('base64url')
    return { claim: `${jti}${secret}`, claimHash: createHash('sha256').update(secret).digest('base64url') }
}

const { claim: CLAIM, claimHash: CLAIM_HASH } = drawnClaim('row-1')
const parked = (payload: object) => ({ ...payload, claimHash: CLAIM_HASH })
const row = (over: object = {}) => ({ jti: 'row-1', agent_id: '', workspace_id: 7, user_id: 'user-1', kind: 'composio', payload: parked(COMPOSIO), expires_at: new Date(Date.now() + 60_000).toISOString(), ...over })

// Reads answer `read`; a write answers the rows it changed, none when `written` is empty.
function withRows(read: unknown, written: unknown[] = [{ jti: 'row-1' }]) {
    const db = fakeSupabase((_table, calls: readonly SupabaseCall[]) => ({ data: writeMethodOf(calls) ? written : read }))
    withServiceRole(db)
    return db
}

const spends = (db: ReturnType<typeof withRows>) => db.writes('oauth_pending_grants').filter(write => write.method === 'update')

beforeEach(() => {
    vi.clearAllMocks()
})

describe('purgeExpiredGrants', () => {
    it('deletes the expired rows, and hands back the Composio account of a Vault entry and of a coworker', async () => {
        const db = withRows(null, [row(), row({ agent_id: 'agent-1', payload: parked({ ...COMPOSIO, key: 'gmail', connectedAccountId: 'ca_2' }) }), row({ payload: parked(MANAGED) }), row({ kind: 'spent', payload: null })])
        expect(await purgeExpiredGrants()).toEqual([ABANDONED, { workspaceId: 7, connectedAccountId: 'ca_2' }])
        expect(db.writes('oauth_pending_grants')).toEqual([expect.objectContaining({ method: 'delete', filters: expect.arrayContaining([expect.objectContaining({ method: 'lt', args: ['expires_at', expect.any(String)] })]) })])
    })

    it('names no account for a payload that does not read as a sign-in', async () => {
        withRows(null, [row({ payload: { kind: 'composio', key: 'item-1' } }), row({ payload: { ...COMPOSIO, connectedAccountId: 42 } }), row({ payload: 'composio' })])
        expect(await purgeExpiredGrants()).toEqual([])
    })
})

describe('holdsParkedSignIn', () => {
    it('is true of a row the callback filled or someone claimed, and of no other', async () => {
        withRows(row())
        expect(await holdsParkedSignIn('row-1')).toBe(true)
        withRows(row({ kind: 'spent', payload: null }))
        expect(await holdsParkedSignIn('row-1')).toBe(true)
        withRows(row({ kind: null, payload: null }))
        expect(await holdsParkedSignIn('row-1')).toBe(false)
        withRows(null)
        expect(await holdsParkedSignIn('row-1')).toBe(false)
    })
})

describe('parkSignIn', () => {
    const grant = { jti: 'row-1', agentId: '' } as Parameters<typeof parkSignIn>[0]

    it('draws a fresh claim for the row and keeps only its hash', async () => {
        const db = withRows(null)
        const first = await parkSignIn(grant, COMPOSIO as never)
        const second = await parkSignIn(grant, COMPOSIO as never)

        expect(first).toMatch(/^row-1[\w-]{22}$/)
        expect(second).not.toBe(first)
        const [write] = db.writes('oauth_pending_grants')
        expect(JSON.stringify(write.payload)).not.toContain(first.slice(-22))
        expect(write.payload).toMatchObject({ kind: 'composio', payload: { ...COMPOSIO, claimHash: expect.any(String) } })
    })

    // A claimed row is spent, not deleted: a callback replayed on it finds nothing to fill.
    it('fills only a row never parked nor claimed', async () => {
        const db = withRows(null, [])
        await expect(parkSignIn(grant, COMPOSIO as never)).rejects.toThrow(SIGN_IN_EXPIRED)
        expect(db.writes('oauth_pending_grants')[0].filters).toEqual(expect.arrayContaining([expect.objectContaining({ method: 'is', args: ['kind', null] }), expect.objectContaining({ method: 'is', args: ['payload', null] })]))
    })
})

describe('claimSignIn', () => {
    it('refuses the row id alone before reading anything', async () => {
        const db = withRows(row())
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        await expect(claimSignIn(`${CLAIM}.extra`, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        expect(db.calls).toEqual([])
    })

    // The row id travels in the app's link: a claim guessed or drawn for another row spends nothing, so
    // whoever holds the id cannot burn the right person's sign-in.
    it('refuses a claim that is not the one drawn for the row, and leaves the row to its owner', async () => {
        const db = withRows(row())
        await expect(claimSignIn(drawnClaim('row-1').claim, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        expect(spends(db)).toEqual([])
        expect(await claimSignIn(CLAIM, CLAIMANT)).toEqual(COMPOSIO)
    })

    it('refuses a row parked before claims were drawn, without spending it', async () => {
        const db = withRows(row({ payload: COMPOSIO }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        expect(spends(db)).toEqual([])
    })

    it('hands the parked sign-in to who started it, and spends the row without deleting it', async () => {
        const db = withRows(row())
        expect(await claimSignIn(CLAIM, CLAIMANT)).toEqual(COMPOSIO)
        expect(spends(db)).toEqual([expect.objectContaining({ payload: { kind: 'spent', payload: null }, filters: expect.arrayContaining([expect.objectContaining({ method: 'not', args: ['payload', 'is', null] })]) })])
        expect(db.writes('oauth_pending_grants').some(write => write.method === 'delete')).toBe(false)
    })

    it('refuses a row already spent, and the loser of two claims at once', async () => {
        withRows(row({ kind: 'spent', payload: null }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        withRows(row(), [])
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
    })

    it('names the Vault account a refused or expired claim leaves', async () => {
        withRows(row())
        await expect(claimSignIn(CLAIM, { ...CLAIMANT, userId: 'user-2' })).rejects.toMatchObject({ abandoned: ABANDONED })
        withRows(row({ expires_at: new Date(Date.now() - 1).toISOString() }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ abandoned: ABANDONED })
    })

    it("names the coworker's account a claim by someone else leaves", async () => {
        withRows(row({ agent_id: 'agent-1', payload: parked({ ...COMPOSIO, key: 'gmail' }) }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: { workspaceId: 7, connectedAccountId: 'ca_1' } })
    })

    it('reads a sign-in without the fields an older hub did not write yet', async () => {
        const mcp = { kind: 'mcp', serverName: 'notion', token: { accessToken: 'at', refreshToken: 'rt', expiresAt: 1795000000000 } }
        withRows(row({ payload: parked(mcp) }))
        expect(await claimSignIn(CLAIM, CLAIMANT)).toEqual(mcp)
        withRows(row({ payload: parked(MANAGED) }))
        expect(await claimSignIn(CLAIM, CLAIMANT)).toEqual(MANAGED)
    })

    it('reads a field a provider left null as absent, instead of calling the sign-in expired', async () => {
        const mcp = { kind: 'mcp', serverName: 'notion', token: { accessToken: 'at', clientId: 'c', clientSecret: null, refreshToken: null, expiresAt: null } }
        withRows(row({ payload: parked(mcp) }))
        const signIn = await claimSignIn(CLAIM, CLAIMANT)
        expect(signIn).toEqual({ kind: 'mcp', serverName: 'notion', token: { accessToken: 'at', clientId: 'c' } })
        expect(signIn.kind === 'mcp' && signIn.token.clientSecret).toBeUndefined()
    })

    it('keeps what else the provider put in the token', async () => {
        const managed = { ...MANAGED, token: { accessToken: 'at', tokenType: 'bearer' } }
        withRows(row({ payload: parked(managed) }))
        expect(await claimSignIn(CLAIM, CLAIMANT)).toEqual(managed)
    })

    it('treats a payload missing a field or of the wrong type as no sign-in', async () => {
        withRows(row({ payload: parked({ kind: 'mcp', serverName: 'notion' }) }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        withRows(row({ payload: parked({ ...MANAGED, token: { accessToken: 7 } }) }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        withRows(row({ payload: parked({ ...COMPOSIO, kind: 'unknown' }) }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
    })

    it('names none for a sign-in still empty or a row gone', async () => {
        withRows(row({ kind: null, payload: null }))
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ abandoned: null })
        withRows(null)
        await expect(claimSignIn(CLAIM, CLAIMANT)).rejects.toMatchObject({ abandoned: null })
    })
})
