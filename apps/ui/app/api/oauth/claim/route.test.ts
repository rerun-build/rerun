import { claimParkedSignIn } from '@/app/api/_services/oauth-claim.service'
import { getVaultItem, putVaultToken } from '@/lib/engine/vault-client'
import { openHostResult } from '@/lib/oauth/host-sign-in'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: async () => ({ id: 'user-1' }) }))
vi.mock('@/app/api/_auth/access', () => ({ memberActor: async () => ({ kind: 'user', userId: 'user-1', workspaceId: 7 }), requireAgentWorkspaceId: vi.fn(), workspaceActor: vi.fn() }))
vi.mock('@/app/api/_services/oauth-claim.service', () => ({ claimParkedSignIn: vi.fn(), finishParkedSignIn: vi.fn() }))
vi.mock('@/app/api/_services/vault-sign-in.service', () => ({ connectVaultManaged: vi.fn() }))
vi.mock('@/app/api/_services/vault.service', () => ({ assertCanAdd: vi.fn(), vaultContext: async () => ({ conn: { baseUrl: 'https://engine.test', apiKey: null } }) }))
vi.mock('@/lib/engine/vault-client', () => ({ getVaultItem: vi.fn(), putVaultToken: vi.fn() }))
vi.mock('@/lib/oauth/host-sign-in', () => ({ forgetNonce: (res: Response) => res, openHostResult: vi.fn() }))

const SERVER = { serverName: 'asana', mcpUrl: 'https://mcp.asana.com/v2/mcp' }
const TOKEN = { accessToken: 'at', refreshToken: 'rt', tokenEndpoint: 'https://auth.test/token', obtainedAt: 1, clientId: 'asana-id' }

describe('GET /api/oauth/claim for a Vault entry', () => {
    beforeEach(() => {
        vi.stubEnv('RERUN_ASANA_MCP_CLIENT_ID', 'asana-id')
        vi.stubEnv('RERUN_ASANA_MCP_CLIENT_SECRET', 'asana-secret')
        const back = { agentId: '', workspaceId: 7, userId: 'user-1', target: { flow: 'mcp', ...SERVER, vaultItem: 'item-1' } }
        vi.mocked(openHostResult).mockReturnValue({ back, outcome: { ok: true, claim: 'claim' } } as never)
        vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-1', oauth: { serverName: SERVER.serverName, url: SERVER.mcpUrl } } as never)
        vi.mocked(claimParkedSignIn).mockResolvedValue({ kind: 'mcp', ...SERVER, token: TOKEN })
    })

    afterEach(() => vi.unstubAllEnvs())

    it("marks a token of Rerun's own client for a refresh by the hub, without the secret", async () => {
        const res = await GET(new Request('https://agency.test/api/oauth/claim?r=x'))

        expect(await res.text()).toContain('mcp-oauth-success')
        expect(putVaultToken).toHaveBeenCalledWith(expect.anything(), 'item-1', 'asana', { ...TOKEN, hubRefresh: true })
    })
})
