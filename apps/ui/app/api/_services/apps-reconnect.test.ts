import { beforeEach, describe, expect, it, vi } from 'vitest'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { fakeSupabase, keeps, tableResolver, writeMethodOf } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { stripe } from '@/ee/lib/billing/stripe'
import { reportWorkspaceEvent } from '@/lib/apps/analytics'
import { createTrigger, fireTrigger } from '@/lib/engine/client'
import { readRegistry, upsertRegistryEntry } from '@/lib/services/registry'
import { getMe, login, submitCheckpoint } from '@/lib/apps/linkup/client'
import { parseEnvelope } from '@/lib/apps/linkup/envelope'
import { handleLinkupEnvelope, type InboundConnection } from '@/lib/apps/inbound'
import { connectWhatsapp, disconnectConnection, submitAppCheckpoint } from './apps.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_auth/access', () => ({ assertAgentAccess: vi.fn(), assertAgentInWorkspace: vi.fn() }))
vi.mock('@/app/api/_auth/ownership', () => ({ AuthorizationError: class AuthorizationError extends Error {}, requireWorkspaceContext: vi.fn() }))
vi.mock('@/app/api/_services/audit.service', () => ({ auditByOfCaller: vi.fn(), recordAudit: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ host: 'box', apiKey: 'key' })) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ name: 'Rerun' })) }))
vi.mock('@/lib/engine/client', () => ({
    createTrigger: vi.fn(async () => ({ slug: 'whatsapp-messages', token: 'tok-new' })),
    deleteTrigger: vi.fn(async () => undefined),
    fireTrigger: vi.fn(async () => ({ fired: true })),
    EngineRequestError: class EngineRequestError extends Error {},
    getAgent: vi.fn(async () => ({ config: { mcpServers: [] } })),
    getTrigger: vi.fn(),
    patchMcpServers: vi.fn(async () => undefined),
    updateTrigger: vi.fn(),
}))
vi.mock('@/lib/services/registry', () => ({ readRegistry: vi.fn(), upsertRegistryEntry: vi.fn() }))
vi.mock('@/lib/apps/analytics', () => ({ reportWorkspaceEvent: vi.fn() }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'global'), aiHelperOn: vi.fn(async () => true) }))
vi.mock('@/lib/apps/attachments', () => ({ summarizeAttachments: vi.fn(async () => []) }))
vi.mock('@/lib/apps/connections', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/apps/connections')>()), claimQuota: vi.fn(async () => true) }))
vi.mock('@/lib/apps/linkup/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/apps/linkup/client')>()),
    submitCheckpoint: vi.fn(),
    login: vi.fn(),
    deleteAccount: vi.fn(async () => undefined),
    createWebhook: vi.fn(async () => ({ webhookId: 'wh-new', secret: 'secret' })),
    getMe: vi.fn(),
}))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({
    ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()),
    stripe: (await import('@/ee/test/stripe-fake')).fakeStripe(),
}))
vi.mock('@/ee/services/lifetime-addons.service', () => ({
    adoptPendingLifetimeAddonsSubscription: vi.fn(async () => false),
    createLifetimeAddonsCheckout: vi.fn(),
    removeLifetimeAddonSlot: vi.fn(),
    resumeLifetimeAddons: vi.fn(),
    settleLifetimeAddonsCheckout: vi.fn(),
}))

type Row = Record<string, unknown>

const WORKSPACE = 7
const RECEPTIONIST = 'receptionist'
const NUMBER = '919390871922'
const TEST_SENDER = '919849761991'
const OLD = 'conn-old'
const NEW = 'conn-new'

const DEFAULTS: Record<string, Row> = {
    app_connection_agents: { wake_on_events: [], trigger_slug: null, trigger_token: null, created_at: '2026-12-03', allowed_chats: null, hidden_chats: [], wake_keywords: [], wake_types: [], read_only: false },
}

// Rows held per table: a write lands in them and a read answers from them, as PostgREST would.
function database(tables: Record<string, Row[]>) {
    const read = tableResolver(tables)
    return fakeSupabase((table, calls) => {
        const write = writeMethodOf(calls)
        const rows = (tables[table] ??= [])
        const matches = (row: Row) => calls.every(call => keeps(row, call))
        if (write === 'delete') {
            tables[table] = rows.filter(row => !matches(row))
            // app_connection_routes references its binding `on delete cascade`.
            if (table === 'app_connection_agents') {
                const gone = rows.filter(matches)
                tables.app_connection_routes = (tables.app_connection_routes ?? []).filter(route => !gone.some(binding => binding.agent_id === route.agent_id && binding.connection_id === route.connection_id))
            }
        }
        if (write === 'update') for (const row of rows.filter(matches)) Object.assign(row, calls.find(call => call.method === 'update')!.args[0])
        if (write === 'insert' || write === 'upsert') {
            const payload = calls.find(call => call.method === write)!.args[0]
            for (const row of [payload].flat() as Row[]) {
                const exists = table === 'app_connection_agents' && rows.some(other => other.agent_id === row.agent_id && other.connection_id === row.connection_id)
                if (!exists) rows.push({ ...DEFAULTS[table], ...row })
            }
        }
        return read(table, calls)
    })
}

function message(from: string) {
    return parseEnvelope(JSON.stringify({ event_id: `evt-${from}`, account_id: 'acc', platform: 'whatsapp', event: { type: 'message', message_text: 'Hi', sender: { phone_number: from }, conversation_id: `${from}@s.whatsapp.net`, message_id: `m-${from}` } }))!
}

function inbound(id: string): InboundConnection {
    return { id, workspace_id: WORKSPACE, app_slug: 'whatsapp', label: 'Spashta Diagnostics', provider_member_id: NUMBER, status: 'connected', provider_webhook_secret: 'secret' }
}

async function woken(tables: Record<string, Row[]>, connectionId: string, from: string): Promise<number> {
    const supabase = database(tables)
    await handleLinkupEnvelope(supabase.client, inbound(connectionId), message(from))
    const [, , , properties] = vi.mocked(reportWorkspaceEvent).mock.calls.at(-1)!
    return (properties as { woken: number }).woken
}

// The receptionist wakes on the number and answers only the test sender: what the customer of RER-734
// had before the number was disconnected.
function workspace(): Record<string, Row[]> {
    return {
        workspaces: [{ id: WORKSPACE, plan: 'lifetime', stripe_subscription_id: null, stripe_addons_subscription_id: 'sub_addons', subscription_status: 'active', boxes_archived_at: null }],
        workspace_apps: [{ workspace_id: WORKSPACE, app_slug: 'whatsapp', status: 'active', slots: 1, trial_ends_at: null, trial_settled_at: null }],
        app_trial_claims: [],
        agents: [{ id: RECEPTIONIST, workspace_id: WORKSPACE, engine_agent_id: 'engine-receptionist', disabled_at: null }],
        app_connections: [
            { id: OLD, workspace_id: WORKSPACE, app_slug: 'whatsapp', status: 'connected', provider_account_id: 'acc-old', provider_member_id: NUMBER, label: 'Spashta Diagnostics', provider_webhook_id: 'wh-old', unlisted_agent_id: null, ignore_unlisted: true, created_at: '2026-12-02' },
            { id: NEW, workspace_id: WORKSPACE, app_slug: 'whatsapp', status: 'connecting', provider_account_id: 'acc-new', provider_member_id: null, label: null, provider_webhook_id: null, unlisted_agent_id: null, ignore_unlisted: false, created_at: '2026-12-03' },
        ],
        // RER-1062: it reads only the test sender's chat and never replies.
        app_connection_agents: [
            { agent_id: RECEPTIONIST, app_slug: 'whatsapp', connection_id: OLD, wake_on_events: ['message_received'], trigger_slug: 'whatsapp-messages', trigger_token: 'tok-old', created_at: '2026-12-02', allowed_chats: [`${TEST_SENDER}@s.whatsapp.net`], hidden_chats: [], wake_keywords: [], wake_types: [], read_only: true },
        ],
        app_connection_routes: [{ id: 'route-1', connection_id: OLD, agent_id: RECEPTIONIST, sender_number: `+${TEST_SENDER}`, sender_name: 'Test phone', created_at: '2026-12-02' }],
    }
}

function signedInAs(tables: Record<string, Row[]>) {
    const supabase = database(tables)
    withServiceRole(supabase)
    vi.mocked(requireWorkspaceContext).mockResolvedValue({ workspace: { id: WORKSPACE }, userId: 'u-1', supabase: supabase.client } as never)
}

// Disconnect the old number, then sign the new connection in as `phoneNumber`.
async function disconnectThenConnect(tables: Record<string, Row[]>, phoneNumber = NUMBER) {
    signedInAs(tables)
    await disconnectConnection('whatsapp', OLD)
    vi.mocked(submitCheckpoint).mockResolvedValue({ status: 'connected', accountId: 'acc-new' })
    vi.mocked(getMe).mockResolvedValue({ phone_number: phoneNumber, name: 'Spashta Diagnostics' })
    await expect(submitAppCheckpoint('whatsapp', NEW)).resolves.toMatchObject({ status: 'connected', connectionId: NEW })
}

function appConnected() {
    const call = vi.mocked(reportWorkspaceEvent).mock.calls.find(([, , event]) => event === 'app_connected')
    return call?.[3]
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(readRegistry).mockResolvedValue({ services: { 'whatsapp-pro': { app: { appSlug: 'whatsapp', serverName: 'whatsapp_pro' } } } } as never)
    vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({
        id: 'sub_addons',
        status: 'active',
        cancel_at_period_end: false,
        metadata: { kind: 'lifetime_addons' },
        items: { data: [{ id: 'si_1', price: { id: 'price_whatsapp_slot' }, quantity: 2, current_period_end: 1_800_000_000 }] },
    } as never)
})

// RER-734: a number frozen at Linkup stays "connected", so the customer disconnects it and connects it
// again, which makes a new connection.
describe('a number disconnected and connected again', () => {
    it('wakes the same coworker, for the same senders', async () => {
        const tables = workspace()
        expect(await woken(tables, OLD, TEST_SENDER)).toBe(1)

        await disconnectThenConnect(tables)

        expect(tables.app_connection_agents).toEqual([
            expect.objectContaining({ agent_id: RECEPTIONIST, connection_id: NEW, wake_on_events: ['message_received'], trigger_slug: 'whatsapp-messages', trigger_token: 'tok-new', allowed_chats: [`${TEST_SENDER}@s.whatsapp.net`], read_only: true }),
        ])
        expect(createTrigger).toHaveBeenCalledOnce()
        expect(tables.app_connection_routes).toEqual([expect.objectContaining({ connection_id: NEW, agent_id: RECEPTIONIST, sender_number: `+${TEST_SENDER}`, sender_name: 'Test phone' })])
        expect(tables.app_connections.find(row => row.id === NEW)).toMatchObject({ status: 'connected', ignore_unlisted: true })

        vi.mocked(fireTrigger).mockClear()
        expect(await woken(tables, NEW, TEST_SENDER)).toBe(1)
        expect(fireTrigger).toHaveBeenCalledWith(expect.anything(), 'engine-receptionist', 'whatsapp-messages', expect.objectContaining({ token: 'tok-new' }), expect.anything())
        expect(await woken(tables, NEW, '33612345678')).toBe(0)
        expect(appConnected()).toMatchObject({ restored_coworkers: 1, restore_failures: 0 })
    })

    it('still asks before posting', async () => {
        const tables = workspace()
        tables.app_connections[0].ask_before_posting = true
        await disconnectThenConnect(tables)

        expect(tables.app_connections.find(row => row.id === NEW)).toMatchObject({ ask_before_posting: true })
    })

    it('gives it back once only', async () => {
        const tables = workspace()
        await disconnectThenConnect(tables)

        expect(tables.app_connections.find(row => row.id === OLD)).toMatchObject({ status: 'deleted', disconnected_setup: null })
    })

    it('leaves another number to start from nothing', async () => {
        const tables = workspace()
        await disconnectThenConnect(tables, '33600000000')

        expect(tables.app_connection_agents).toEqual([])
        expect(createTrigger).not.toHaveBeenCalled()
        expect(tables.app_connections.find(row => row.id === OLD)).toMatchObject({ status: 'deleted', disconnected_setup: expect.objectContaining({ coworkers: [expect.objectContaining({ agentId: RECEPTIONIST, wakeOnEvents: ['message_received'] })] }) })
    })

    it('skips a coworker deleted in the meantime, and still connects', async () => {
        const tables = workspace()
        signedInAs(tables)
        await disconnectConnection('whatsapp', OLD)
        tables.agents = []
        vi.mocked(submitCheckpoint).mockResolvedValue({ status: 'connected', accountId: 'acc-new' })
        vi.mocked(getMe).mockResolvedValue({ phone_number: NUMBER, name: 'Spashta Diagnostics' })

        await expect(submitAppCheckpoint('whatsapp', NEW)).resolves.toMatchObject({ status: 'connected' })
        expect(tables.app_connection_agents).toEqual([])
        expect(tables.app_connection_routes).toEqual([])
        // With its only listed sender gone, ignoring everyone else would leave the number waking nobody.
        expect(tables.app_connections.find(row => row.id === NEW)).toMatchObject({ ignore_unlisted: false, unlisted_agent_id: null })
    })

    it('skips a coworker the app was uninstalled from in the meantime', async () => {
        const tables = workspace()
        vi.mocked(readRegistry).mockResolvedValue({ services: {} } as never)
        await disconnectThenConnect(tables)

        expect(tables.app_connection_agents).toEqual([])
        expect(createTrigger).not.toHaveBeenCalled()
        expect(appConnected()).toMatchObject({ restored_coworkers: 0, restore_failures: 0 })
    })

    // RER-1062: a coworker given back the number never holds it, even for a moment, without its limits.
    it('keeps the private chats closed when the engine fails right after the number is given back', async () => {
        const tables = workspace()
        signedInAs(tables)
        await disconnectConnection('whatsapp', OLD)
        vi.mocked(upsertRegistryEntry).mockRejectedValueOnce(new Error('engine unreachable'))
        vi.mocked(submitCheckpoint).mockResolvedValue({ status: 'connected', accountId: 'acc-new' })
        vi.mocked(getMe).mockResolvedValue({ phone_number: NUMBER, name: 'Spashta Diagnostics' })
        await expect(submitAppCheckpoint('whatsapp', NEW)).resolves.toMatchObject({ status: 'connected' })

        expect(upsertRegistryEntry).toHaveBeenCalled()
        expect(tables.app_connection_agents).toEqual([expect.objectContaining({ agent_id: RECEPTIONIST, connection_id: NEW, allowed_chats: [`${TEST_SENDER}@s.whatsapp.net`], read_only: true })])
        expect(appConnected()).toMatchObject({ restored_coworkers: 0, restore_failures: 1 })
    })

    it('counts a coworker the engine did not give its wake-up back, and still connects', async () => {
        const tables = workspace()
        vi.mocked(createTrigger).mockRejectedValueOnce(new Error('engine unreachable'))
        await disconnectThenConnect(tables)

        expect(appConnected()).toMatchObject({ restored_coworkers: 0, restore_failures: 1 })
    })

    it('leaves a number disconnected more than a week ago to start from nothing', async () => {
        const tables = workspace()
        signedInAs(tables)
        await disconnectConnection('whatsapp', OLD)
        tables.app_connections.find(row => row.id === OLD)!.updated_at = new Date(Date.now() - 8 * 86_400_000).toISOString()
        vi.mocked(submitCheckpoint).mockResolvedValue({ status: 'connected', accountId: 'acc-new' })
        vi.mocked(getMe).mockResolvedValue({ phone_number: NUMBER, name: 'Spashta Diagnostics' })

        await expect(submitAppCheckpoint('whatsapp', NEW)).resolves.toMatchObject({ status: 'connected' })
        expect(tables.app_connection_agents).toEqual([])
        expect(createTrigger).not.toHaveBeenCalled()
        expect(appConnected()).not.toHaveProperty('restored_coworkers')
    })
})

describe('a second number', () => {
    it.each([true, false])('asks before posting when the first one does (%s)', async asks => {
        const tables = workspace()
        tables.app_connections = [{ ...tables.app_connections[0], ask_before_posting: asks }]
        signedInAs(tables)
        vi.mocked(login).mockRejectedValue(new Error('stopped after the account is opened'))

        await expect(connectWhatsapp({ phoneNumber: '+33600000000', pairingCode: true })).rejects.toThrow()
        expect(tables.app_connections.at(-1)).toMatchObject({ connected_by: 'u-1', ask_before_posting: asks })
    })
})
