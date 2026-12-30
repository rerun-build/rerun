import { beforeEach, describe, expect, it, vi } from 'vitest'

import { hashApiKey } from '@/lib/mcp/api-keys'
import { fakeSupabase, writeMethodOf, type FakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { sessionWithMembership } from '@/test/session-membership'
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), ...(await import('@/test/cloud-fakes')).CLOUD_ENTITLEMENTS }))

const mocks = vi.hoisted(() => ({ getServerSession: vi.fn() }))

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: mocks.getServerSession, getSessionWorkspace: mocks.getServerSession }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => ({ ...(await import('@rerun/contracts')).RERUN_BRAND, name: 'Nordlys' }) }))
vi.mock('@/lib/app-origin', () => ({ appOriginOf: async () => 'https://app.rerun.build' }))

const { createApiKeyAction, listApiKeysAction, revokeApiKeyAction } = await import('./api-keys.actions')

const WORKSPACE_ID = 7
const READ_ONLY = { type: 'read_only' } as const
const NOTHING = { coworkers: 'none', conversations: 'none', memory: 'none', databases: 'none', automations: 'none', vault: 'none' } as const

function database(resolve: (table: string, calls: readonly SupabaseCall[]) => { data?: unknown; count?: number } | undefined = () => undefined, role: 'admin' | 'member' = 'admin'): FakeSupabase {
    const db = fakeSupabase((table, calls) => (table === 'workspace_members' ? { data: { user_id: 'user-1', role } } : resolve(table, calls)))
    withServiceRole(db)
    return db
}

function signedIn(workspace: { subscription_status: string | null }) {
    mocks.getServerSession.mockImplementation(
        sessionWithMembership({
            user: { id: 'user-1', workspace_id: WORKSPACE_ID },
            workspace: { id: WORKSPACE_ID, name: 'Acme', ...workspace },
            session: { id: 'user-1', email: 'me@acme.test' },
            workspaceRefused: false,
        }),
    )
}

beforeEach(() => {
    vi.clearAllMocks()
    signedIn({ subscription_status: 'active' })
})

describe('createApiKeyAction', () => {
    it('refuses a member who is not an admin', async () => {
        const db = database(() => ({ count: 0 }), 'member')

        await expect(createApiKeyAction('CI', READ_ONLY)).resolves.toEqual({ ok: false, error: 'Only an admin can manage API keys', code: 'adminOnlyApiKeys' })
        expect(db.writes('api_keys')).toHaveLength(0)
    })

    it('refuses a workspace whose subscription is over', async () => {
        signedIn({ subscription_status: 'canceled' })
        const db = database()

        const result = await createApiKeyAction('CI', READ_ONLY)

        expect(result.ok).toBe(false)
        expect(db.writes('api_keys')).toHaveLength(0)
    })


    it('lets a workspace on trial create a key', async () => {
        signedIn({ subscription_status: 'trialing' })
        database(() => ({ count: 0 }))

        await expect(createApiKeyAction('CI', READ_ONLY)).resolves.toMatchObject({ ok: true })
    })

    it('names the brand on a key the team of the organization creates', async () => {
        const db = fakeSupabase((table, calls) => (table === 'workspace_members' ? { data: { user_id: 'user-1', role: 'admin', organization_staff: true } } : writeMethodOf(calls) ? undefined : { data: [{ id: 'box-1' }], count: 0 }))
        withServiceRole(db)

        await createApiKeyAction('CI', READ_ONLY)

        expect(db.writes('api_keys').map(write => (write.payload as { created_by: string }).created_by)).toEqual(['Nordlys'])
    })

    it('refuses a twenty-first active key', async () => {
        const db = database((table, calls) => (table === 'api_keys' && !writeMethodOf(calls) ? { count: 20 } : undefined))

        await expect(createApiKeyAction('CI', READ_ONLY)).resolves.toEqual({ ok: false, error: 'This workspace already has 20 active keys. Revoke one to create another.', code: 'tooManyActiveKeys', params: { max: 20 } })
        expect(db.writes('api_keys')).toHaveLength(0)
    })

    it('counts only the unrevoked lasting keys of this workspace, not one an OAuth client has yet to collect', async () => {
        const db = database(() => ({ count: 3 }))

        await createApiKeyAction('CI', READ_ONLY)

        const count = db.chainsOn('api_keys').find(chain => !writeMethodOf(chain))!
        expect(count.filter(call => call.method !== 'from' && call.method !== 'select').map(call => [call.method, ...call.args])).toEqual([
            ['eq', 'workspace_id', WORKSPACE_ID],
            ['is', 'revoked_at', null],
            ['is', 'expires_at', null],
            ['in', 'scope', ['account', 'read_only', 'custom']],
        ])
    })

    it('stores only the hash and the display prefix, and hands the raw key back once', async () => {
        const db = database(() => ({ count: 0 }))

        const result = await createApiKeyAction('  CI  ', READ_ONLY)
        if (!result.ok) throw new Error(result.error)

        const [write] = db.writes('api_keys')
        expect(write.payload).toEqual({ id: expect.any(String), workspace_id: WORKSPACE_ID, name: 'CI', key_prefix: result.key.slice(0, 12), key_hash: hashApiKey(result.key), created_by: 'me@acme.test', created_by_user_id: 'user-1', scope: 'read_only', tool_access: null })
        expect(JSON.stringify(write.payload)).not.toContain(result.key)
    })

    it('writes the access chosen: full access as an account key, custom with its levels', async () => {
        const db = database(() => ({ count: 0 }))

        await createApiKeyAction('Laptop', { type: 'full' })
        await createApiKeyAction('Sales dashboard', { type: 'custom', levels: { ...NOTHING, databases: 'write', coworkers: 'read' } })
        await createApiKeyAction('Activepieces', { type: 'custom', levels: { ...NOTHING, conversations: ['send_message'] } })

        expect(db.writes('api_keys').map(write => write.payload)).toMatchObject([
            { scope: 'account', tool_access: null },
            { scope: 'custom', tool_access: { ...NOTHING, databases: 'write', coworkers: 'read' } },
            { scope: 'custom', tool_access: { ...NOTHING, conversations: ['send_message'] } },
        ])
    })

    it('refuses a custom key that reaches nothing, or levels and tools it does not know', async () => {
        const db = database(() => ({ count: 0 }))

        await expect(createApiKeyAction('Nothing', { type: 'custom', levels: NOTHING })).resolves.toMatchObject({ ok: false, code: 'keyNeedsAccess' })
        await expect(createApiKeyAction('Admin', { type: 'custom', levels: { ...NOTHING, databases: 'admin' } as never })).resolves.toMatchObject({ ok: false, code: 'keyNeedsAccess' })
        await expect(createApiKeyAction('Empty', { type: 'custom', levels: { ...NOTHING, conversations: [] } })).resolves.toMatchObject({ ok: false, code: 'keyNeedsAccess' })
        await expect(createApiKeyAction('Made up', { type: 'custom', levels: { ...NOTHING, conversations: ['send_message', 'made_up'] } })).resolves.toMatchObject({ ok: false, code: 'keyNeedsAccess' })
        await expect(createApiKeyAction('Misfiled', { type: 'custom', levels: { ...NOTHING, conversations: ['delete_agent'] } })).resolves.toMatchObject({ ok: false, code: 'keyNeedsAccess' })
        await expect(createApiKeyAction('Unknown', { type: 'owner' } as never)).resolves.toMatchObject({ ok: false, code: 'keyNeedsAccess' })
        expect(db.writes('api_keys')).toHaveLength(0)
    })

    it('refuses an empty name and a name past sixty characters', async () => {
        database(() => ({ count: 0 }))

        await expect(createApiKeyAction('   ', READ_ONLY)).resolves.toMatchObject({ ok: false })
        await expect(createApiKeyAction('x'.repeat(61), READ_ONLY)).resolves.toEqual({ ok: false, error: 'Keep the name under 60 characters.', code: 'nameTooLongDot', params: { max: 60 } })
    })
})

describe('revokeApiKeyAction', () => {
    it('refuses a member who is not an admin', async () => {
        const db = database(() => ({ data: { workspace_id: WORKSPACE_ID } }), 'member')

        await expect(revokeApiKeyAction('key-1')).resolves.toEqual({ ok: false, error: 'Only an admin can manage API keys', code: 'adminOnlyApiKeys' })
        expect(db.writes('api_keys')).toHaveLength(0)
    })

    it('answers Key not found for a key of another workspace and writes nothing', async () => {
        const db = database(table => (table === 'api_keys' ? { data: { workspace_id: 99 } } : undefined))

        await expect(revokeApiKeyAction('key-1')).resolves.toEqual({ ok: false, error: 'Key not found', code: 'keyNotFound' })
        expect(db.writes('api_keys')).toHaveLength(0)
    })

    it('answers Key not found for a key that does not exist', async () => {
        const db = database()

        await expect(revokeApiKeyAction('key-1')).resolves.toEqual({ ok: false, error: 'Key not found', code: 'keyNotFound' })
        expect(db.writes('api_keys')).toHaveLength(0)
    })

    it('stamps revoked_at on a key of the workspace', async () => {
        const db = database((table, calls) => (table === 'api_keys' && !writeMethodOf(calls) ? { data: { workspace_id: WORKSPACE_ID } } : undefined))

        await expect(revokeApiKeyAction('key-1')).resolves.toEqual({ ok: true })
        const [write] = db.writes('api_keys')
        expect(write.payload).toEqual({ revoked_at: expect.any(String) })
        expect(write.filters.map(call => call.args)).toEqual([['id', 'key-1']])
    })
})

describe('listApiKeysAction', () => {
    it('refuses a member whose role lacks the developers permission', async () => {
        const db = database(table => (table === 'api_keys' ? { data: [{ id: 'a', name: 'Live', key_prefix: 'rk_a', created_by: null, last_used_at: null, created_at: new Date().toISOString(), expires_at: null }] } : undefined), 'member')

        await expect(listApiKeysAction()).resolves.toEqual({ ok: false, error: 'Only an admin can manage API keys', code: 'adminOnlyApiKeys' })
        expect(db.chainsOn('api_keys')).toHaveLength(0)
    })

    it('leaves out a key past its expiry', async () => {
        const past = new Date(Date.now() - 1000).toISOString()
        const future = new Date(Date.now() + 60_000).toISOString()
        database(table =>
            table === 'api_keys'
                ? {
                      data: [
                          { id: 'a', name: 'Live', key_prefix: 'rk_a', created_by: null, last_used_at: null, created_at: past, expires_at: null },
                          { id: 'b', name: 'Import · Grok', key_prefix: 'rk_b', created_by: null, last_used_at: null, created_at: past, expires_at: future },
                          { id: 'c', name: 'Import · OpenClaw', key_prefix: 'rk_c', created_by: null, last_used_at: null, created_at: past, expires_at: past },
                      ],
                  }
                : undefined,
        )

        const result = await listApiKeysAction()
        if (!result.ok) throw new Error(result.error)
        expect(result.keys.map(key => key.id)).toEqual(['a', 'b'])
    })

    it('tells each key its type', async () => {
        const at = new Date().toISOString()
        const row = (id: string, scope: string) => ({ id, name: id, key_prefix: `rk_${id}`, created_by: null, last_used_at: null, created_at: at, expires_at: null, scope })
        database(table => (table === 'api_keys' ? { data: [row('a', 'account'), row('b', 'read_only'), row('c', 'custom'), row('d', 'agent_import')] } : undefined))

        const result = await listApiKeysAction()
        if (!result.ok) throw new Error(result.error)
        expect(result.keys.map(key => key.type)).toEqual(['full', 'read_only', 'custom', 'import'])
    })
})
