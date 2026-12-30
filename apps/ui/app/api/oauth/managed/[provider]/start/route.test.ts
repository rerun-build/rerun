import { AccessDeniedError, assertAgentAccess } from '@/app/api/_auth/access'
import { assertCanAdd, readItem } from '@/app/api/_services/vault.service'
import { requestSite } from '@/lib/brand/request-site'
import { decodeManagedContext } from '@/lib/managed/oauth'
import { getManagedProvider } from '@/lib/managed/registry'
import { readRegistry, type ServiceRegistry } from '@/lib/services/registry'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const CONN = { baseUrl: 'https://engine.test', apiKey: null }

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ organizationId: null, name: 'Rerun' })) }))
vi.mock('@/app/api/_auth/permissions', async () => ({ assertPermissionOnAgent: (await import('@/app/api/_auth/access')).assertAgentAccess }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), assertAgentAccess: vi.fn(async () => ({ actor: { kind: 'workspace', workspaceId: 7 } })) }))
vi.mock('@/app/api/_services/services.service', () => ({ loadManifest: vi.fn() }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn(async () => ({ conn: CONN, engineAgentId: 'engine-agent' })) }))
vi.mock('@/app/api/_services/vault.service', () => ({ vaultContext: vi.fn(async () => ({ actor: { kind: 'user', userId: 'user-1', workspaceId: 7 }, conn: CONN })), assertCanAdd: vi.fn(), readItem: vi.fn() }))
vi.mock('@/lib/services/registry', () => ({
    readRegistry: vi.fn(),
    resolveRegistryEntry: (registry: ServiceRegistry, key: string) => (registry.services[key] ? { key, entry: registry.services[key] } : null),
}))
vi.mock('@/lib/managed/registry', () => ({ getManagedProvider: vi.fn() }))
vi.mock('@/lib/brand/request-site', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/brand/request-site')>()), requestSite: vi.fn(async () => ({ kind: 'rerun' })) }))

const start = (body: object, provider = 'typeform') => POST(new Request(`https://rerun.test/api/oauth/managed/${provider}/start`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ provider }) })

beforeEach(() => {
    vi.clearAllMocks()
    withServiceRole(fakeSupabase())
    vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
    vi.stubEnv('TYPEFORM_ID', 'tf-id')
    vi.mocked(getManagedProvider).mockImplementation(id => ({ id, label: 'Typeform', tools: [], oauth: { authorizationEndpoint: 'https://tf.test/authorize', tokenEndpoint: 'https://tf.test/token', scopes: [], clientIdEnv: 'TYPEFORM_ID', clientSecretEnv: 'TYPEFORM_SECRET' } }))
    vi.mocked(readItem).mockResolvedValue({ id: 'item-2', slug: 'typeform', managed: { provider: 'typeform', serverName: 'typeform' } } as never)
})

afterEach(() => vi.unstubAllEnvs())

describe('POST /api/oauth/managed/[provider]/start', () => {
    it("starts a coworker's own account, in the workspace it is in", async () => {
        vi.mocked(readRegistry).mockResolvedValue({ services: { typeform: { status: 'needs_auth', config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '', managed: { provider: 'typeform', serverName: 'typeform' } } } })
        const res = await start({ agentId: 'agent-1', key: 'typeform' })
        expect(res.status).toBe(200)
        expect(decodeManagedContext(res.cookies.getAll()[0].value)).toMatchObject({ agentId: 'agent-1', key: 'typeform', workspaceId: 7 })
    })

    it('refuses the key of another app, or of none the coworker holds, whatever the page sends', async () => {
        vi.mocked(readRegistry).mockResolvedValue({ services: { gmail: { status: 'needs_auth', config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '' }, facebook: { status: 'needs_auth', config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '', managed: { provider: 'facebook', serverName: 'facebook' } } } })
        for (const key of ['gmail', 'facebook', 'unknown']) {
            const res = await start({ agentId: 'agent-1', key, serverName: 'typeform' })
            expect(res.status).toBe(400)
            expect(await res.json()).toMatchObject({ code: 'noProviderConnectionToSetUp' })
            expect(res.cookies.getAll()).toEqual([])
        }
    })

    it('starts a Vault entry with no coworker', async () => {
        const res = await start({ vaultItemId: 'item-2' })
        expect(res.status).toBe(200)
        expect(new URL((await res.json()).authorizationUrl).origin).toBe('https://tf.test')
        expect(decodeManagedContext(res.cookies.getAll()[0].value)).toMatchObject({ agentId: '', key: 'item-2', vault: { itemId: 'item-2', workspaceId: 7 } })
        expect(assertAgentAccess).not.toHaveBeenCalled()
    })

    it('sends a Vault entry started on an organization’s address through Rerun’s own, which the provider knows', async () => {
        vi.mocked(requestSite).mockResolvedValueOnce({ kind: 'organization', organizationId: 'org-1', suspended: false } as never)
        const res = await start({ vaultItemId: 'item-2' })
        expect(res.status).toBe(200)
        expect(new URL((await res.json()).authorizationUrl).pathname).toBe('/api/oauth/host/start')
        expect(res.cookies.getAll().map(cookie => cookie.name)).toEqual([expect.stringMatching(/^host_oauth_/)])
    })

    it('refuses an entry of another provider', async () => {
        const res = await start({ vaultItemId: 'item-2' }, 'facebook')
        expect(res.status).toBe(400)
        expect(await res.json()).toMatchObject({ code: 'vaultEntryOtherServer' })
        expect(res.cookies.getAll()).toEqual([])
    })

    it('refuses a member who may not add to the Vault, before the entry is read', async () => {
        vi.mocked(assertCanAdd).mockRejectedValueOnce(new AccessDeniedError('vaultManageOnly'))
        expect(await (await start({ vaultItemId: 'item-2' })).json()).toMatchObject({ code: 'vaultManageOnly' })
        expect(readItem).not.toHaveBeenCalled()
    })

    it('refuses an app only the team turns on, on a coworker and from the Vault', async () => {
        withServiceRole(fakeSupabase(tableResolver({ services: [{ slug: 'typeform', name: 'Typeform', team_activation: true, manifest: {} }] })))
        vi.mocked(readRegistry).mockResolvedValue({ services: { typeform: { status: 'needs_auth', config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '', managed: { provider: 'typeform', serverName: 'typeform' } } } })
        vi.mocked(readItem).mockResolvedValue({ id: 'item-2', slug: 'typeform', managed: { provider: 'typeform', serverName: 'typeform' } } as never)
        for (const body of [{ agentId: 'agent-1', key: 'typeform' }, { vaultItemId: 'item-2' }]) {
            const res = await start(body)
            expect(await res.json()).toMatchObject({ code: 'appNeedsTeamActivation' })
            expect(res.cookies.getAll()).toEqual([])
        }
    })
})
