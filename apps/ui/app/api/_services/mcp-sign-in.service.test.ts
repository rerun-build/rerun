// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { admin, conn, item, managerOfA, resetVault, user } from './vault.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { supportsForemanCoworker } from '@/lib/engine/client'
import { getVaultItemMcpStatuses, listVaultItems } from '@/lib/engine/vault-client'
import { featuresForActor } from '@/lib/workspace/features.server'
import { getCustomMcpServer } from './custom-mcp.service'
import { mcpSignInServer, vaultSignInEntry, vaultSignInServer } from './mcp-sign-in.service'

vi.mock('./custom-mcp.service', () => ({ getCustomMcpServer: vi.fn(async () => null), mcpServerLook: vi.fn(async () => ({ displayName: 'From the catalog', icon: null })) }))
vi.mock('@/lib/workspace/features.server', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/workspace/features.server')>()), featuresForActor: vi.fn() }))

const FOREMAN = 'cos-1'
const URL_OF_ROMA = 'https://mcp.roma.test/mcp'
const roma = (over: Record<string, unknown> = {}) => item({ id: 'roma-1', kind: 'mcp', slug: null, name: 'Roma', status: 'needs_auth', tokens: [], mcpServers: [{ name: 'roma', url: URL_OF_ROMA, headers: {}, env: {}, args: [] }], oauth: { serverName: 'roma', url: URL_OF_ROMA }, ...over })
const holds = (...items: unknown[]) => vi.mocked(listVaultItems).mockResolvedValue(items as never)

beforeEach(() => {
    resetVault()
    vi.mocked(supportsForemanCoworker).mockResolvedValue(true)
    vi.mocked(featuresForActor).mockResolvedValue({ vault: true, connectApps: true } as never)
    vi.mocked(getCustomMcpServer).mockResolvedValue(null)
    holds(roma())
})

describe('the entry of the Vault a sign-in card names', () => {
    it('is one lent to the coworker, by name or with everyone', async () => {
        expect(await vaultSignInEntry('alice', 'roma', admin)).toMatchObject({ id: 'roma-1' })
        expect(await vaultSignInEntry('bob', 'roma', admin)).toBeNull()
        holds(roma({ agentIds: [], sharedWithAll: true }))
        expect(await vaultSignInEntry('bob', 'roma', admin)).toMatchObject({ id: 'roma-1' })
    })

    it('is any entry the person sees for the Chief of Staff', async () => {
        expect(await vaultSignInEntry(FOREMAN, 'roma', managerOfA)).toMatchObject({ id: 'roma-1' })
        holds(roma({ agentIds: ['e-carol'] }))
        expect(await vaultSignInEntry(FOREMAN, 'roma', admin)).toMatchObject({ id: 'roma-1' })
        expect(await vaultSignInEntry(FOREMAN, 'roma', managerOfA)).toBeNull()
    })

    it('is none when two entries share the name', async () => {
        holds(roma({ agentIds: ['e-alice'] }), roma({ id: 'roma-2', agentIds: ['e-bob'] }))
        expect(await vaultSignInEntry(FOREMAN, 'roma', admin)).toBeNull()
        expect(await vaultSignInEntry('bob', 'roma', admin)).toMatchObject({ id: 'roma-2' })
    })

    it('is never an app of the catalog, a server with a key of its own, nor anything while the Vault is closed', async () => {
        holds(roma({ kind: 'service', slug: 'roma' }))
        expect(await vaultSignInEntry(FOREMAN, 'roma', admin)).toBeNull()
        holds(roma({ oauth: undefined }))
        expect(await vaultSignInEntry('alice', 'roma', admin)).toBeNull()
        holds(roma())
        vi.mocked(featuresForActor).mockResolvedValue({ vault: false, connectApps: true } as never)
        expect(await vaultSignInEntry('alice', 'roma', admin)).toBeNull()
    })
})

describe('the server of the card', () => {
    it('carries the name of the entry, and is not dialed while it waits on its sign-in', async () => {
        expect(await vaultSignInServer('alice', 'roma', admin)).toEqual({ server: { name: 'roma', displayName: 'Roma', transport: 'http', host: 'mcp.roma.test', icon: null, signInUrl: URL_OF_ROMA }, status: 'needs_auth', toolCount: 0, vaultItemId: 'roma-1' })
        expect(getVaultItemMcpStatuses).not.toHaveBeenCalled()
    })

    it('is dialed once signed in, unknown when the machine cannot tell', async () => {
        holds(roma({ status: 'active', tokens: ['roma'] }))
        vi.mocked(getVaultItemMcpStatuses).mockResolvedValueOnce([{ name: 'roma', status: 'connected', transport: 'http', toolCount: 4 }] as never)
        expect(await vaultSignInServer('alice', 'roma', admin)).toMatchObject({ status: 'connected', toolCount: 4 })
        expect(getVaultItemMcpStatuses).toHaveBeenCalledWith(conn, 'roma-1', ['roma'])
        vi.mocked(getVaultItemMcpStatuses).mockRejectedValueOnce(new Error('timeout'))
        expect(await vaultSignInServer('alice', 'roma', admin)).toMatchObject({ status: 'unknown' })
    })

    it('is named without being dialed when no probe is asked', async () => {
        holds(roma({ status: 'active', tokens: ['roma'] }))
        expect(await vaultSignInServer('alice', 'roma', admin, { probe: false })).toMatchObject({ server: { displayName: 'Roma', host: 'mcp.roma.test' }, status: 'unknown' })
        expect(getVaultItemMcpStatuses).not.toHaveBeenCalled()
    })

    it('keeps its sign-in for a member who may not add to the Vault, whose start says why it is refused', async () => {
        holds(roma({ agentIds: ['e-bob'] }))
        expect(await vaultSignInServer('bob', 'roma', user)).toMatchObject({ server: { signInUrl: URL_OF_ROMA }, vaultItemId: 'roma-1' })
    })

    it('falls back on a server of the coworker’s own, which the Vault wins over', async () => {
        const own = { server: { name: 'roma', displayName: 'Own' }, status: 'connected' }
        vi.mocked(getCustomMcpServer).mockResolvedValue(own as never)
        expect(await mcpSignInServer('alice', 'roma', admin)).toMatchObject({ vaultItemId: 'roma-1' })
        expect(await mcpSignInServer('bob', 'roma', admin)).toBe(own)
    })
})
