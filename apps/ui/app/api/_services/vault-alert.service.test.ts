import { beforeEach, describe, expect, it, vi } from 'vitest'

import { pushNotification } from '@rerun/cloud/email'
import { EngineRequestError } from '@/lib/engine/client'
import { getVaultItem } from '@/lib/engine/vault-client'
import { fakeSupabase, keeps, tableResolver, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

import { sendAccountSignedOutEmail } from './email.service'
import { alertHeadBannerByLocale } from '@/lib/email/board-banner'
import { loadPresence } from './presence.service'
import { alertLostVaultEntry, closeVaultAlert } from './vault-alert.service'
import { findWorkspaceEngine } from './workspace-engine.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/vault-client', () => ({ getVaultItem: vi.fn() }))
vi.mock('@rerun/cloud/email', () => ({ pushNotification: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn() }))
vi.mock('./presence.service', () => ({ loadPresence: vi.fn() }))
vi.mock('./email.service', () => ({ sendAccountSignedOutEmail: vi.fn() }))
vi.mock('@/lib/email/board-banner', () => ({ BANNER_WARM_BACKGROUND_MS: 0, alertHeadBannerByLocale: vi.fn((head: object) => async () => `https://app.test/og/alert-head?${JSON.stringify(head)}`) }))

const WORKSPACE_ID = 7
const KEY = 'workspace:7:vault:item-1'

type Incident = { user_id: string; source_key: string; opened_at: string; resolved_at: string | null }
let incidents: Incident[]
let tables: Record<string, object[]>
let stored: Array<Record<string, unknown>>
let db: FakeSupabase

const member = (user_id: string, role = 'admin') => ({ workspace_id: WORKSPACE_ID, user_id, role, organization_staff: false })
const entry = (over: Record<string, unknown> = {}) => ({ id: 'item-1', kind: 'service', slug: 'hubspot', name: 'HubSpot', status: 'needs_auth', agentIds: ['e1', 'e2'], sharedWithAll: false, mcpServers: [], ...over })

function database(): FakeSupabase {
    const read = tableResolver(new Proxy({}, { get: (_, table: string) => (table === 'notification_incidents' ? incidents : (tables[table] ?? [])) }))
    const fake = fakeSupabase((table, calls) => {
        const args = calls[0].args[1] as Record<string, string>
        if (table === 'rpc:email_domain_is_blocked') return { data: false }
        if (table === 'rpc:open_notification_incident') {
            const known = incidents.find(incident => incident.user_id === args.p_user_id && incident.source_key === args.p_source_key)
            if (known && !known.resolved_at) return { data: false }
            if (known) Object.assign(known, { opened_at: new Date().toISOString(), resolved_at: null })
            else incidents.push({ user_id: args.p_user_id, source_key: args.p_source_key, opened_at: new Date().toISOString(), resolved_at: null })
            return { data: true }
        }
        if (table === 'rpc:resolve_notification_incidents') {
            for (const incident of incidents) if (incident.source_key === args.p_source_key) incident.resolved_at ??= new Date().toISOString()
            return { data: [] }
        }
        if (table === 'notification_incidents' && writeMethodOf(calls) === 'update') {
            const change = calls.find(call => call.method === 'update')?.args[0] as Partial<Incident>
            for (const incident of incidents) if (calls.every(call => keeps(incident, call))) Object.assign(incident, change)
            return { data: null }
        }
        if (table === 'notifications' && writeMethodOf(calls) === 'insert') {
            stored.push(calls.find(call => call.method === 'insert')?.args[0] as Record<string, unknown>)
            return { data: { id: `n${stored.length}` } }
        }
        return read(table, calls)
    })
    Object.assign(fake.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@acme.io` } } }) } } })
    return fake
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('UNSUBSCRIBE_SECRET', 'test-secret')
    incidents = []
    stored = []
    tables = {
        workspaces: [{ id: WORKSPACE_ID, name: 'Acme' }],
        workspace_members: [member('ada'), member('bob'), member('carl', 'member')],
        users: ['ada', 'bob', 'carl'].map(id => ({ id, email_notification_prefs: { version: 2, email: false }, locale: null })),
        agents: [
            { id: 'a1', name: 'Lead Scout', engine_agent_id: 'e1', workspace_id: WORKSPACE_ID, disabled_at: null },
            { id: 'a2', name: 'Blog Writer', engine_agent_id: 'e2', workspace_id: WORKSPACE_ID, disabled_at: null },
            { id: 'a3', name: 'Inbox Triage', engine_agent_id: 'e3', workspace_id: WORKSPACE_ID, disabled_at: null },
        ],
    }
    db = database()
    withServiceRole(db)
    vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i', conn: { baseUrl: 'http://box', apiKey: null }, managed: true })
    vi.mocked(getVaultItem).mockResolvedValue(entry() as never)
    vi.mocked(loadPresence).mockResolvedValue([])
    vi.mocked(sendAccountSignedOutEmail).mockResolvedValue({ ok: true, id: 'email-1' })
})

const sentTo = () => vi.mocked(sendAccountSignedOutEmail).mock.calls.map(([input]) => input.to)

describe('alertLostVaultEntry', () => {
    it('emails every admin which app stopped and which coworkers use it, with a link to its entry', async () => {
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')

        expect(sentTo()).toEqual(['ada@acme.io', 'bob@acme.io'])
        expect(sendAccountSignedOutEmail).toHaveBeenCalledWith(expect.objectContaining({ kind: 'app', account: 'HubSpot', coworkers: ['Lead Scout', 'Blog Writer'], workspaceName: 'Acme', reconnectUrl: expect.stringMatching(/\/\?workspace=7&vault=item-1$/) }))
        expect(alertHeadBannerByLocale).toHaveBeenCalledWith({ subject: { app: 'hubspot' }, state: 'signedOut' }, expect.objectContaining({ workspaceId: WORKSPACE_ID }), 0)
        expect(sendAccountSignedOutEmail).toHaveBeenCalledWith(expect.objectContaining({ headUrl: expect.stringContaining('/og/alert-head?') }))
    })

    it('rings the bell and the devices of the admins only, in their language', async () => {
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')

        expect(stored).toEqual([expect.objectContaining({ event: 'vault_lost', kind: 'connector', agent_id: null, recipients: { ada: 'workspace', bob: 'workspace' }, metadata: { vaultItemId: 'item-1', app: 'HubSpot', notice: { key: 'vaultLost', values: { app: 'HubSpot' } } } })])
        expect(pushNotification).toHaveBeenCalledWith(db.client, expect.objectContaining({ agentId: null, agentName: 'HubSpot', recipients: { ada: 'workspace', bob: 'workspace' }, sourceKey: KEY, notificationIds: { ada: 'n1', bob: 'n1' } }))
    })

    it('emails once while the connection stays lost', async () => {
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')

        expect(sentTo()).toEqual(['ada@acme.io', 'bob@acme.io'])
    })

    it('emails a connection that keeps falling and coming back once a day', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T00:53:00Z') })
        try {
            await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
            await closeVaultAlert(WORKSPACE_ID, entry())
            vi.setSystemTime(new Date('2026-12-21T02:00:00Z'))
            await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
            expect(sentTo()).toEqual(['ada@acme.io', 'bob@acme.io'])

            await closeVaultAlert(WORKSPACE_ID, entry())
            vi.setSystemTime(new Date('2026-12-22T01:00:00Z'))
            await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
            expect(sentTo()).toEqual(['ada@acme.io', 'bob@acme.io', 'ada@acme.io', 'bob@acme.io'])
        } finally {
            vi.useRealTimers()
        }
    })

    it('emails once for two entries of the same app, and still rings the bell for each', async () => {
        vi.mocked(getVaultItem).mockImplementation(async (_conn, id) => entry({ id, name: id === 'item-2' ? ' hubspot ' : 'HubSpot' }) as never)
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
        await alertLostVaultEntry(WORKSPACE_ID, 'item-2')

        expect(sentTo()).toEqual(['ada@acme.io', 'bob@acme.io'])
        expect(stored).toHaveLength(2)
        expect(pushNotification).toHaveBeenCalledTimes(2)
    })

    it('emails again a day later for another entry of an app whose first entry was left signed out', async () => {
        vi.mocked(getVaultItem).mockImplementation(async (_conn, id) => entry({ id }) as never)
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T00:00:00Z') })
        try {
            await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
            vi.setSystemTime(new Date('2026-12-22T01:00:00Z'))
            await alertLostVaultEntry(WORKSPACE_ID, 'item-2')

            expect(sentTo()).toEqual(['ada@acme.io', 'bob@acme.io', 'ada@acme.io', 'bob@acme.io'])
        } finally {
            vi.useRealTimers()
        }
    })

    it('names no coworker for an entry shared with everyone', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(entry({ sharedWithAll: true }) as never)
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')

        expect(sendAccountSignedOutEmail).toHaveBeenCalledWith(expect.objectContaining({ coworkers: [] }))
    })

    it('leaves the admins who have the app open out of the email, not out of the bell', async () => {
        vi.mocked(loadPresence).mockResolvedValue([{ user_id: 'ada', last_seen_at: new Date().toISOString() }] as never)
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')

        expect(sentTo()).toEqual(['bob@acme.io'])
        expect(stored[0]?.recipients).toEqual({ ada: 'workspace', bob: 'workspace' })
    })

    it('says nothing about an entry deleted since, and never throws', async () => {
        vi.mocked(getVaultItem).mockRejectedValueOnce(new EngineRequestError('vault item not found', 404))
        await alertLostVaultEntry(WORKSPACE_ID, 'item-1')
        vi.mocked(getVaultItem).mockRejectedValueOnce(new Error('box down'))
        await expect(alertLostVaultEntry(WORKSPACE_ID, 'item-1')).resolves.toBeUndefined()

        expect(stored).toEqual([])
        expect(sendAccountSignedOutEmail).not.toHaveBeenCalled()
    })
})
