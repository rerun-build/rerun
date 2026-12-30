import type { Actor } from '@/app/api/_auth/access'
import { putVaultToken } from '@/lib/engine/vault-client'
import type { ParkedSignIn } from '@/lib/oauth/pending-grant'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claimParkedSignIn } from './oauth-claim.service'
import { claimVaultSignIn } from './vault-connect.service'
import { readItem, vaultContext } from './vault.service'

vi.mock('./oauth-claim.service', () => ({ claimParkedSignIn: vi.fn() }))
vi.mock('./vault.service', () => ({ assertCanAdd: vi.fn(), markVaultEntryAuthorized: vi.fn(), readItem: vi.fn(), vaultContext: vi.fn() }))
vi.mock('./vault-sign-in.service', () => ({ connectVaultComposio: vi.fn(), connectVaultManaged: vi.fn(), discardVaultComposioAccount: vi.fn() }))
vi.mock('@/app/api/v1/_lib/service-view', () => ({ requestingDesktop: vi.fn(), vaultConnectUrl: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ putVaultToken: vi.fn() }))

const ACTOR = { kind: 'user', userId: 'user-1', workspaceId: 7, role: 'admin', boxScope: 'all' } as Actor
const CONN = { baseUrl: 'https://engine.test', apiKey: null }
const TOKEN = { accessToken: 'at', refreshToken: 'rt', tokenEndpoint: 'https://auth.test/token', obtainedAt: 1 }

async function claimFor(serverName: string, url: string, token: Extract<ParkedSignIn, { kind: 'mcp' }>['token']) {
    vi.mocked(readItem).mockResolvedValue({ id: 'item-1', oauth: { serverName, url } } as never)
    vi.mocked(claimParkedSignIn).mockResolvedValue({ kind: 'mcp', serverName, mcpUrl: url, token })
    await claimVaultSignIn('item-1', 'claim', { actor: ACTOR })
}

describe('claimVaultSignIn', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(vaultContext).mockResolvedValue({ actor: ACTOR, conn: CONN } as never)
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'gh-id')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'gh-secret')
    })

    afterEach(() => vi.unstubAllEnvs())

    it("marks a token of Rerun's own client for a refresh by the hub, without the secret", async () => {
        await claimFor('github', 'https://api.githubcopilot.com/mcp/', { ...TOKEN, clientId: 'gh-id' })
        expect(putVaultToken).toHaveBeenCalledWith(CONN, 'item-1', 'github', { ...TOKEN, clientId: 'gh-id', hubRefresh: true })
    })

    it('hands over the secret of a client registered for this entry alone', async () => {
        await claimFor('acme', 'https://mcp.acme.test/mcp', { ...TOKEN, clientId: 'dcr-id', clientSecret: 'dcr-secret' })
        expect(putVaultToken).toHaveBeenCalledWith(CONN, 'item-1', 'acme', { ...TOKEN, clientId: 'dcr-id', clientSecret: 'dcr-secret' })
    })
})
