import type { UserActor } from '@/app/api/_auth/access'
import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { DESKTOP_LINK_TOKEN } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A sign-in started from the phone or the desktop app ends in a browser with no session: the link the
// hub hands the app opens anywhere. What finishes it must be something only the browser that went
// through the provider is given, never a value the one who asked for the link already holds.

const MEMBER = { userId: 'user-a', workspaceId: 7, agentId: 'agent-a' }
const ACTOR: UserActor = { kind: 'user', userId: MEMBER.userId, workspaceId: MEMBER.workspaceId, role: 'admin', boxScope: 'all' } as UserActor
const PROVIDER_TOKEN = 'token-of-whoever-approved'
const VAULT_ITEM = { id: 'item-1', name: 'Acme', oauth: { serverName: 'acme', url: 'https://mcp.acme.test/mcp' } }

const jar = vi.hoisted(() => ({ cookies: {} as Record<string, string> }))
const engine = vi.hoisted(() => ({ writes: [] as { to: string; serverName: string; accessToken: string }[] }))

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (name: string) => (jar.cookies[name] === undefined ? undefined : { name, value: jar.cookies[name] }) }) }))
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<typeof import('next/server')>()), after: () => undefined }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async () => ({ organizationId: null, name: 'Rerun' }) }))
vi.mock('@/lib/brand/request-site', () => ({ hostOrganizationId: async () => null }))
vi.mock('@/lib/services/editions', () => ({ assertSignInOffered: async () => undefined }))
vi.mock('@/app/api/_services/custom-mcp.service', () => ({
    getCustomMcpServer: async (_agentId: string, name: string) => ({ server: { name, displayName: 'Acme', transport: 'http', host: 'mcp.acme.test', icon: null, signInUrl: 'https://mcp.acme.test/mcp' }, status: 'needs_auth' }),
}))
vi.mock('@/app/api/_services/service-sign-in.service', () => ({ markComposioAuthorized: vi.fn(), markManagedAuthorized: vi.fn(), markServiceAuthorized: vi.fn() }))
vi.mock('@/app/api/_services/services.service', () => ({ getServiceDetails: vi.fn(), loadManifest: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: async (agentId: string) => ({ conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: `engine-${agentId}` }) }))
vi.mock('@/app/api/_services/vault.service', () => ({ readItem: async (ctx: { conn: never }, id: string) => (await import('@/lib/engine/vault-client')).getVaultItem(ctx.conn, id), vaultContext: async () => ({ actor: ACTOR, conn: { baseUrl: 'https://engine.test', apiKey: null }, coworkers: [], byEngineId: new Map() }), assertCanAdd: async () => undefined, markVaultEntryAuthorized: async () => undefined }))
vi.mock('@/lib/engine/vault-client', () => ({
    getVaultItem: async () => VAULT_ITEM,
    getVaultOAuthClient: async () => null,
    patchVaultItem: async () => undefined,
    putVaultToken: async (_conn: unknown, itemId: string, serverName: string, token: { accessToken: string }) => void engine.writes.push({ to: `vault:${itemId}`, serverName, accessToken: token.accessToken }),
}))
vi.mock('@/lib/vault/tokens', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/vault/tokens')>()), putConnectorToken: async (_conn: unknown, engineAgentId: string, serverName: string, token: { accessToken: string }) => void engine.writes.push({ to: engineAgentId, serverName, accessToken: token.accessToken }) }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitConnectionEvent: async () => undefined }))
vi.mock('@/lib/mcp-oauth', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/mcp-oauth')>()),
    discoverAuthServer: async () => ({ authorizationEndpoint: 'https://auth.acme.test/authorize', tokenEndpoint: 'https://auth.acme.test/token', scopesSupported: ['read'], resource: 'https://mcp.acme.test/mcp' }),
    resolveClient: async () => ({ clientId: 'rerun-client' }),
    exchangeCode: async () => ({ accessToken: PROVIDER_TOKEN, refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000, scope: 'read' }),
}))

const { mintConnectTicket } = await import('./mobile-ticket')
const { GET: start } = await import('@/app/api/oauth/mobile/start/route')
const { GET: callback } = await import('@/app/api/mcp/oauth/callback/route')
const { claimParkedSignIn, finishParkedSignIn } = await import('@/app/api/_services/oauth-claim.service')
const { claimVaultSignIn } = await import('@/app/api/_services/vault-connect.service')
const { workspaceActor } = await import('@/app/api/_auth/access')

const headers = { host: 'app.rerun.test', 'x-forwarded-proto': 'https' }
type Subject = { server: string } | { vaultItem: string }

// What POST …/connect hands back to the member's app.
function startLink(subject: Subject, desktop?: 'stable'): string {
    const agentId = 'vaultItem' in subject ? '' : MEMBER.agentId
    const ticket = mintConnectTicket({ ...subject, agentId, workspaceId: MEMBER.workspaceId, userId: MEMBER.userId, ...(desktop ? { desktop } : {}) } as Parameters<typeof mintConnectTicket>[0])
    return `https://app.rerun.test/api/oauth/mobile/start?t=${encodeURIComponent(ticket)}`
}

const jtiOf = (link: string): string => JSON.parse(Buffer.from(new URL(link).searchParams.get('t')!.split('.')[0], 'base64url').toString('utf8')).jti

// One browser: it opens the link, keeps the cookies, comes back from the provider once it approved.
async function finishInBrowser(link: string): Promise<URL> {
    jar.cookies = {}
    const opened = await start(new Request(link, { headers }))
    for (const cookie of opened.cookies.getAll()) jar.cookies[cookie.name] = cookie.value
    const state = new URL(opened.headers.get('location')!).searchParams.get('state')
    const back = await callback(new Request(`https://app.rerun.test/api/mcp/oauth/callback?code=approved&state=${state}`, { headers }))
    return new URL(back.headers.get('location')!)
}

// The table the sign-ins wait in, with its primary key and the rows a claim deletes.
function pendingGrants() {
    const rows: Record<string, unknown>[] = []
    return fakeSupabase((table, calls) => {
        if (table !== 'oauth_pending_grants') return undefined
        const write = writeMethodOf(calls)
        const written = calls.find(call => call.method === write)?.args[0] as Record<string, unknown> | undefined
        const matching = rows.filter(row => calls.every(call => keeps(row, call)))
        if (write === 'insert') {
            if (rows.some(row => row.jti === written!.jti)) return { error: { code: '23505', message: 'duplicate key' } }
            rows.push({ ...written })
            return { data: null }
        }
        if (write === 'update') {
            for (const row of matching) Object.assign(row, written)
            return { data: matching }
        }
        if (write === 'delete') {
            for (const row of matching) rows.splice(rows.indexOf(row), 1)
            return { data: matching }
        }
        return { data: calls.some(call => call.method === 'maybeSingle') ? (matching[0] ?? null) : matching }
    })
}

async function claimForCoworker(claim: string): Promise<void> {
    const parked = await claimParkedSignIn(claim, MEMBER)
    await finishParkedSignIn(MEMBER.agentId, workspaceActor(MEMBER.workspaceId), parked)
}

beforeEach(() => {
    vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
    withServiceRole(pendingGrants())
    engine.writes = []
})

afterEach(() => vi.unstubAllEnvs())

describe('a sign-in started from an app', () => {
    it('cannot be claimed with what the link itself carries', async () => {
        const link = startLink({ server: 'acme' })
        const back = await finishInBrowser(link)
        expect(back.searchParams.get('status')).toBe('success')

        await expect(claimForCoworker(jtiOf(link))).rejects.toMatchObject({ status: 409 })
        expect(engine.writes).toEqual([])
    })

    it('cannot be claimed for a Vault entry with what the link itself carries', async () => {
        const link = startLink({ vaultItem: VAULT_ITEM.id })
        await finishInBrowser(link)
        await expect(claimVaultSignIn(VAULT_ITEM.id, jtiOf(link), { actor: ACTOR })).rejects.toMatchObject({ status: 409 })
        expect(engine.writes).toEqual([])
    })

    it('lands on the coworker with the claim the browser came back with', async () => {
        const back = await finishInBrowser(startLink({ server: 'acme' }))
        expect(back.protocol).toBe('rerun:')
        await claimForCoworker(back.searchParams.get('claim')!)
        expect(engine.writes).toEqual([{ to: `engine-${MEMBER.agentId}`, serverName: 'acme', accessToken: PROVIDER_TOKEN }])
    })

    // The claim fits what the desktop builds already installed accept, or they drop the link (RER-1848).
    it('lands on the Vault entry with the claim the desktop app came back with', async () => {
        const back = await finishInBrowser(startLink({ vaultItem: VAULT_ITEM.id }, 'stable'))
        expect(back.protocol).toBe('rerun-desktop:')
        const claim = back.searchParams.get('claim')!
        expect(claim).toMatch(DESKTOP_LINK_TOKEN)
        await claimVaultSignIn(VAULT_ITEM.id, claim, { actor: ACTOR })
        expect(engine.writes).toEqual([{ to: `vault:${VAULT_ITEM.id}`, serverName: 'acme', accessToken: PROVIDER_TOKEN }])
    })

    it('is claimed once', async () => {
        const claim = (await finishInBrowser(startLink({ server: 'acme' }))).searchParams.get('claim')!
        await claimForCoworker(claim)
        await expect(claimForCoworker(claim)).rejects.toMatchObject({ status: 409 })
        expect(engine.writes).toHaveLength(1)
    })
    // The app's link is only spent once its row is gone: a claimed row is kept until it expires, so the
    // same link opened again in another browser never reaches the provider.
    it('cannot be opened again once claimed', async () => {
        const link = startLink({ server: 'acme' })
        await claimForCoworker((await finishInBrowser(link)).searchParams.get('claim')!)

        const replay = await start(new Request(link, { headers }))

        expect(replay.headers.get('location') ?? '').not.toContain('auth.acme.test')
        expect(engine.writes).toHaveLength(1)
    })

    it('stays claimable by its owner after a claim that was not drawn for it', async () => {
        const link = startLink({ server: 'acme' })
        const claim = (await finishInBrowser(link)).searchParams.get('claim')!

        await expect(claimForCoworker(`${jtiOf(link)}${'A'.repeat(22)}`)).rejects.toMatchObject({ status: 409 })
        await claimForCoworker(claim)

        expect(engine.writes).toEqual([{ to: `engine-${MEMBER.agentId}`, serverName: 'acme', accessToken: PROVIDER_TOKEN }])
    })
})
