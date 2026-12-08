import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { claimSignIn, holdsParkedSignIn, purgeExpiredGrants, SIGN_IN_EXPIRED } from './pending-grant'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

const COMPOSIO = { kind: 'composio', key: 'item-1', connectedAccountId: 'ca_1' }
const MANAGED = { kind: 'managed', key: 'item-1', provider: 'typeform', serverName: 'typeform', token: { accessToken: 'at' } }
const ABANDONED = { workspaceId: 7, itemId: 'item-1', connectedAccountId: 'ca_1' }
const row = (over: object = {}) => ({ jti: 'row-1', agent_id: '', workspace_id: 7, user_id: 'user-1', payload: COMPOSIO, expires_at: new Date(Date.now() + 60_000).toISOString(), ...over })
const CLAIMANT = { agentId: '', workspaceId: 7, userId: 'user-1' }

function withRows(data: unknown) {
    const db = fakeSupabase(() => ({ data }))
    withServiceRole(db)
    return db
}

beforeEach(() => vi.clearAllMocks())

describe('purgeExpiredGrants', () => {
    it('deletes the expired rows, and hands back the Composio accounts of Vault entries alone', async () => {
        const db = withRows([row(), row({ agent_id: 'agent-1', payload: { ...COMPOSIO, key: 'gmail' } }), row({ payload: MANAGED }), row({ payload: null })])
        expect(await purgeExpiredGrants()).toEqual([ABANDONED])
        expect(db.writes('oauth_pending_grants')).toEqual([expect.objectContaining({ method: 'delete', filters: expect.arrayContaining([expect.objectContaining({ method: 'lt', args: ['expires_at', expect.any(String)] })]) })])
    })

    it('names no account for a payload that does not read as a sign-in', async () => {
        withRows([row({ payload: { kind: 'composio', key: 'item-1' } }), row({ payload: { ...COMPOSIO, connectedAccountId: 42 } }), row({ payload: 'composio' })])
        expect(await purgeExpiredGrants()).toEqual([])
    })
})

describe('holdsParkedSignIn', () => {
    it('is true of a row the callback filled, and of no other', async () => {
        withRows(row())
        expect(await holdsParkedSignIn('row-1')).toBe(true)
        withRows(row({ payload: null }))
        expect(await holdsParkedSignIn('row-1')).toBe(false)
        withRows(null)
        expect(await holdsParkedSignIn('row-1')).toBe(false)
    })
})

describe('claimSignIn', () => {
    it('hands the parked sign-in to who started it', async () => {
        withRows(row())
        expect(await claimSignIn('row-1', CLAIMANT)).toEqual(COMPOSIO)
    })

    it('names the Vault account a refused or expired claim leaves', async () => {
        withRows(row())
        await expect(claimSignIn('row-1', { ...CLAIMANT, userId: 'user-2' })).rejects.toMatchObject({ abandoned: ABANDONED })
        withRows(row({ expires_at: new Date(Date.now() - 1).toISOString() }))
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ abandoned: ABANDONED })
    })

    it('reads a sign-in parked by an older hub, without the fields it did not write yet', async () => {
        const mcp = { kind: 'mcp', serverName: 'notion', token: { accessToken: 'at', refreshToken: 'rt', expiresAt: 1795000000000 } }
        withRows(row({ payload: mcp }))
        expect(await claimSignIn('row-1', CLAIMANT)).toEqual(mcp)
        withRows(row({ payload: MANAGED }))
        expect(await claimSignIn('row-1', CLAIMANT)).toEqual(MANAGED)
    })

    it('reads a field a provider left null as absent, instead of calling the sign-in expired', async () => {
        const mcp = { kind: 'mcp', serverName: 'notion', token: { accessToken: 'at', clientId: 'c', clientSecret: null, refreshToken: null, expiresAt: null } }
        withRows(row({ payload: mcp }))
        const parked = await claimSignIn('row-1', CLAIMANT)
        expect(parked).toEqual({ kind: 'mcp', serverName: 'notion', token: { accessToken: 'at', clientId: 'c' } })
        expect(parked.kind === 'mcp' && parked.token.clientSecret).toBeUndefined()
    })

    it('keeps what else the provider put in the token', async () => {
        const managed = { ...MANAGED, token: { accessToken: 'at', tokenType: 'bearer' } }
        withRows(row({ payload: managed }))
        expect(await claimSignIn('row-1', CLAIMANT)).toEqual(managed)
    })

    it('treats a payload missing a field or of the wrong type as no sign-in', async () => {
        withRows(row({ payload: { kind: 'mcp', serverName: 'notion' } }))
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        withRows(row({ payload: { ...MANAGED, token: { accessToken: 7 } } }))
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
        withRows(row({ payload: { ...COMPOSIO, kind: 'unknown' } }))
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ message: SIGN_IN_EXPIRED, abandoned: null })
    })

    it('names none for a coworker, a sign-in still empty or a row already spent', async () => {
        withRows(row({ agent_id: 'agent-1' }))
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ abandoned: null })
        withRows(row({ payload: null }))
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ abandoned: null })
        withRows(null)
        await expect(claimSignIn('row-1', CLAIMANT)).rejects.toMatchObject({ abandoned: null })
    })
})
