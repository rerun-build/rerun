import { beforeEach, describe, expect, it, vi } from 'vitest'

import { supportsVaultOAuthClient } from '@/lib/engine/client'
import { createVaultItem } from '@/lib/engine/vault-client'
import { fetchPublic } from '@/lib/net/public-fetch'
import { addTestedVaultMcp, addVaultMcp } from './vault-install.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/cloud/apps.server', () => ({ paidAppFlags: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ createVaultItem: vi.fn(async (_c: unknown, input: Record<string, unknown>) => ({ id: 'new', ...input })), getVaultItemMcpStatuses: vi.fn(async () => null) }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), supportsVaultOAuthClient: vi.fn(async () => true) }))
vi.mock('@/lib/net/public-fetch', () => ({ fetchPublic: vi.fn() }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ organizationId: null, name: 'Rerun' })) }))
vi.mock('./services.service', () => ({ loadManifest: vi.fn(), loadWorkspaceManifest: vi.fn(), toAuthMethodSummaries: vi.fn() }))
vi.mock('./vault.service', async () => ({
    rethrowConflict: (await vi.importActual<typeof import('./vault.service')>('./vault.service')).rethrowConflict,
    readItem: async (ctx: { conn: never }, id: string) => (await import('@/lib/engine/vault-client')).getVaultItem(ctx.conn, id),
    vaultContext: vi.fn(async () => ({ actor: { kind: 'user', userId: 'user-1', workspaceId: 7 }, conn: {}, coworkers: [], byEngineId: new Map() })),
    assertCanAdd: vi.fn(async () => {}),
    recordVaultAdded: vi.fn(),
}))

beforeEach(() => {
    vi.clearAllMocks()
})

// RER-1282: a server that registers no client signs in with the OAuth app the person made for it.
describe("addVaultMcp with the person's own OAuth app", () => {
    it('keeps the app on the entry, its secret among the variables, waiting on the sign-in', async () => {
        const created = await addTestedVaultMcp({ name: 'X Ads', url: 'https://ads-api.x.com/mcp', oauthClient: { clientId: ' cid ', clientSecret: 'sec', tokenAuthMethod: 'client_secret_basic' } })
        expect(createVaultItem).toHaveBeenCalledWith(
            {},
            expect.objectContaining({
                oauth: { serverName: 'x-ads', url: 'https://ads-api.x.com/mcp', client: { clientId: 'cid', tokenAuthMethod: 'client_secret_basic', secretVar: 'VAULT_X_ADS_OAUTH_CLIENT_SECRET' } },
                env: { VAULT_X_ADS_OAUTH_CLIENT_SECRET: 'sec' },
                status: 'needs_auth',
            }),
        )
        expect(created.test).toBeNull()
        expect(fetchPublic).not.toHaveBeenCalled()
    })

    it('keeps a public app without a secret', async () => {
        await addVaultMcp({ name: 'X Ads', url: 'https://ads-api.x.com/mcp', oauthClient: { clientId: 'cid', tokenAuthMethod: 'client_secret_post' } })
        expect(createVaultItem).toHaveBeenCalledWith({}, expect.objectContaining({ oauth: { serverName: 'x-ads', url: 'https://ads-api.x.com/mcp', client: { clientId: 'cid', tokenAuthMethod: 'client_secret_post' } }, env: {} }))
    })

    it('keeps a pasted secret without the spaces around it, and one of spaces alone as no secret', async () => {
        await addVaultMcp({ name: 'X Ads', url: 'https://ads-api.x.com/mcp', oauthClient: { clientId: 'cid', clientSecret: ' sec \n', tokenAuthMethod: 'client_secret_post' } })
        expect(vi.mocked(createVaultItem).mock.calls[0][1].env).toEqual({ VAULT_X_ADS_OAUTH_CLIENT_SECRET: 'sec' })

        await addVaultMcp({ name: 'X Ads', url: 'https://ads-api.x.com/mcp', oauthClient: { clientId: 'cid', clientSecret: '   ', tokenAuthMethod: 'client_secret_post' } })
        expect(vi.mocked(createVaultItem).mock.calls[1][1]).toMatchObject({ oauth: { client: { clientId: 'cid', tokenAuthMethod: 'client_secret_post' } }, env: {} })
        expect(vi.mocked(createVaultItem).mock.calls[1][1].oauth?.client?.secretVar).toBeUndefined()
    })

    it('refuses the app on a box that would drop it', async () => {
        vi.mocked(supportsVaultOAuthClient).mockResolvedValueOnce(false)
        await expect(addVaultMcp({ name: 'X Ads', url: 'https://ads-api.x.com/mcp', oauthClient: { clientId: 'cid', tokenAuthMethod: 'client_secret_post' } })).rejects.toMatchObject({ code: 'vaultOAuthClientUnsupported' })
        expect(createVaultItem).not.toHaveBeenCalled()
    })

    it('ignores an app without a Client ID, signing in as before', async () => {
        vi.mocked(fetchPublic).mockResolvedValueOnce(new Response(null, { status: 401 }))
        await addVaultMcp({ name: 'X Ads', url: 'https://ads-api.x.com/mcp', oauthClient: { clientId: '  ', tokenAuthMethod: 'client_secret_post' } })
        expect(vi.mocked(createVaultItem).mock.calls[0][1].oauth).toEqual({ serverName: 'x-ads', url: 'https://ads-api.x.com/mcp' })
    })
})
