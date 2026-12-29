import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { sendNotificationEmail } from '@rerun/cloud/email'
import { vi } from 'vitest'

import { forgetMachine } from '@/lib/engine/engine-memory'
import { fakeSupabase, writeMethodOf, type FakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

// The workspace, its coworkers and its members that the engine webhook tests post as. Each test file
// mocks the modules the route reaches (vi.mock is hoisted per file), then opens this world.

export const BOX_KEY = 'box-key-of-workspace-7'
export const WORKSPACE_ID = 7
const OTHER_WORKSPACE_ID = 99

type AgentRow = { id: string; name: string; space_id: string | null; kind: 'coworker' | 'foreman'; workspace_id: number; engine_agent_id: string }

const AGENTS: AgentRow[] = [
    { id: 'agent-own', name: 'Scout', space_id: 'space-1', kind: 'coworker', workspace_id: WORKSPACE_ID, engine_agent_id: 'engine-own' },
    { id: 'agent-foreign', name: 'Spy', space_id: 'space-9', kind: 'coworker', workspace_id: OTHER_WORKSPACE_ID, engine_agent_id: 'engine-foreign' },
    { id: 'agent-cos', name: 'Chief of Staff', space_id: null, kind: 'foreman', workspace_id: WORKSPACE_ID, engine_agent_id: FOREMAN_AGENT_ID },
]

export function eqValue(calls: readonly SupabaseCall[], column: string): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === column)?.args[1]
}

const MEMBERS = ['user-1', 'user-2']

// What the fake database answers, set by each test and put back by openWorld.
export const world = {
    session: null as { id: string; source: string; title?: string; automation_name?: string | null; owner_user_id?: string | null } | null,
    participants: [] as string[],
    prefsOf: {} as Record<string, unknown>,
    // A member's own settings in this workspace, over the account's.
    memberPrefsOf: {} as Record<string, unknown>,
    // The read of the members' own settings answers an error.
    memberPrefsReadFails: false,
    incidentOpens: true,
    resolvedUsers: [] as string[],
    // The emails of the day, the one about to leave included.
    sentToday: 1,
    authUser: {} as Record<string, unknown>,
    blockedDomain: false,
    // The rows written to `notifications`, by run, event, engine timestamp and message.
    recordedNotifications: new Set<string>(),
}

const recordedKey = (runId: unknown, event: unknown, notifiedAt: unknown, message: unknown) => `${runId}|${event}|${notifiedAt}|${message}`

function resolve(table: string, calls: readonly SupabaseCall[]) {
    if (table === 'engine_pool') {
        if (eqValue(calls, 'engine_api_key') !== BOX_KEY) return { data: null }
        return { data: { claimed_by_workspace_id: WORKSPACE_ID, workspace: { id: WORKSPACE_ID } } }
    }
    if (table === 'agents') {
        // A coworker by its engine id in its workspace, the Chief of Staff by its kind there, or any row by its id.
        const match = AGENTS.find(agent =>
            eqValue(calls, 'id') !== undefined
                ? agent.id === eqValue(calls, 'id')
                : agent.workspace_id === eqValue(calls, 'workspace_id') && (eqValue(calls, 'kind') !== undefined ? agent.kind === eqValue(calls, 'kind') : agent.engine_agent_id === eqValue(calls, 'engine_agent_id')),
        )
        return { data: match ? { id: match.id, name: match.name, space_id: match.space_id, kind: match.kind } : null }
    }
    if (table === 'notifications') {
        const inserted = calls.find(call => call.method === 'insert')?.args[0] as { engine_run_id?: unknown; event?: unknown; notified_at?: unknown; message?: unknown } | undefined
        if (inserted) world.recordedNotifications.add(recordedKey(inserted.engine_run_id, inserted.event, inserted.notified_at, inserted.message))
        if (writeMethodOf(calls)) return { data: { id: 'notification-1' } }
        return { data: world.recordedNotifications.has(recordedKey(eqValue(calls, 'engine_run_id'), eqValue(calls, 'event'), eqValue(calls, 'notified_at'), eqValue(calls, 'message'))) ? [{ id: 'notification-1' }] : [] }
    }
    if (table === 'sessions' && !writeMethodOf(calls)) return { data: world.session }
    if (table === 'session_participants') return { data: world.participants.map(user_id => ({ user_id })) }
    if (table === 'workspace_members') {
        const columns = String(calls.find(call => call.method === 'select')?.args[0] ?? '')
        if (world.memberPrefsReadFails && columns.includes('notification_prefs') && !columns.includes('role')) return { data: null, error: { message: 'timeout' } }
        const asked = eqValue(calls, 'user_id')
        if (asked) return { data: MEMBERS.includes(asked as string) ? { user_id: asked, notification_prefs: world.memberPrefsOf[asked as string] ?? null } : null }
        return { data: MEMBERS.map(user_id => ({ user_id, role: 'member', box_scope: 'all', notification_prefs: world.memberPrefsOf[user_id] ?? null })) }
    }
    if (table === 'spaces') return { data: { workspace_id: WORKSPACE_ID, visibility: 'workspace' } }
    if (table === 'space_members') return { data: [] }
    if (table === 'users' && !writeMethodOf(calls)) {
        const asked = eqValue(calls, 'id')
        if (asked) return { data: { email_notification_prefs: world.prefsOf[asked as string] ?? null } }
        return { data: MEMBERS.map(id => ({ id, email_notification_prefs: world.prefsOf[id] ?? null })) }
    }
    if (table === 'rpc:open_notification_incident') return { data: world.incidentOpens }
    if (table === 'rpc:resolve_notification_incidents') return { data: world.resolvedUsers }
    if (table === 'rpc:email_domain_is_blocked') return { data: world.blockedDomain }
    if (table === 'notification_email_dispatches') return writeMethodOf(calls) ? { data: { id: 'dispatch-1' } } : { count: world.sentToday }
    if (table === 'services') return { data: [{ slug: 'gmail', name: 'Gmail', icon: null, category: 'communication' }] }
    if (table === 'workspace_getting_started') return { data: [] }
    if (table === 'workspace_onboarding') return { data: null }
    return undefined
}

export function request(body: unknown, authorization: string | null = `Bearer ${BOX_KEY}`) {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (authorization) headers.authorization = authorization
    return new Request('https://rerun.test/api/webhooks/engine', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
}

export function notification(overrides: Record<string, unknown> = {}) {
    return { event: 'agent.notification', kind: 'info', agentId: 'engine-own', sessionId: 'engine-session', runId: 'run-1', message: 'Done with the report', timestamp: '2026-09-30T10:00:00.000Z', ...overrides }
}

// Each test starts on the same workspace: its members' settings, no conversation, no email sent today.
export function openWorld(): FakeSupabase {
    // The workspace an engine key names is kept for a moment: each test starts without it.
    forgetMachine(WORKSPACE_ID)
    Object.assign(world, { session: null, participants: [], prefsOf: Object.fromEntries(MEMBERS.map(id => [id, { version: 2, email: true }])), memberPrefsOf: {}, memberPrefsReadFails: false, incidentOpens: true, resolvedUsers: [], sentToday: 1, authUser: {}, blockedDomain: false, recordedNotifications: new Set<string>() })
    const db = fakeSupabase(resolve)
    Object.assign(db.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@acme.io`, ...world.authUser } } }) } } })
    withServiceRole(db)
    vi.mocked(sendNotificationEmail).mockResolvedValue({ ok: true, id: 'email-1' })
    return db
}
