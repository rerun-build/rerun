import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

const state = vi.hoisted(() => ({ db: null as unknown, rung: [] as string[][] }))

vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => (state.db as ReturnType<typeof fakeSupabase>).client }))
vi.mock('@rerun/cloud/email', () => ({
    pushNotification: async (_db: unknown, push: { recipients: object }) => {
        state.rung.push(Object.keys(push.recipients))
    },
}))
vi.mock('@rerun/analytics/server', () => ({ captureServer: async () => {}, deterministicUuid: () => 'uuid' }))
vi.mock('@/lib/ai/generate-run-title', () => ({ generateRunTitle: async () => null }))
vi.mock('./workspace-engine.service', () => ({ authenticateEngineToken: async () => ({ workspaceId: WORKSPACE }) }))
vi.mock('./workspace-owner.service', () => ({ resolveWorkspaceMemberEmail: async () => null, resolveWorkspaceOwner: async () => null }))
vi.mock('./session-preview.service', () => ({ previewUpdate: () => null, recordAgentReply: async () => {} }))
vi.mock('./ai-account-alert.service', () => ({ alertSignedOutAccounts: async () => {}, closeReconnectedAccounts: async () => {} }))
vi.mock('./chat.service', () => ({ ensureSessionRow: async () => 'session-1' }))
vi.mock('@/lib/webhooks/emit', () => ({ emitWebhookEvent: async () => {}, workspaceHasWebhooks: async () => false }))

const WORKSPACE = 31
const CAN = '00000000-0000-4000-8000-00000000ca01'
const EYLUL = '00000000-0000-4000-8000-00000000e701'
const memberRow = (userId: string, workspaceId: number, overrides: object = {}) => ({ user_id: userId, workspace_id: workspaceId, role: 'admin', box_scope: 'all', organization_staff: false, ...overrides })
const recipientsOf = (db: ReturnType<typeof fakeSupabase>) => Object.keys((db.writes('notifications')[0].payload as { recipients: Record<string, string> }).recipients)

function world() {
    const db = fakeSupabase(
        tableResolver({
            workspace_members: [memberRow(CAN, WORKSPACE), memberRow(EYLUL, WORKSPACE, { role: 'member' })],
            users: [
                { id: CAN, email_notification_prefs: {} },
                { id: EYLUL, email_notification_prefs: {} },
            ],
            agents: [{ id: 'agent-1', name: 'Freya', workspace_id: WORKSPACE, space_id: null, kind: 'coworker', engine_agent_id: 'freya' }],
            sessions: [{ id: 'session-1', agent_id: 'agent-1', engine_session_id: 'engine-1', owner_user_id: EYLUL, source: 'dashboard', status: 'working', title: 'Migration', automation_name: null }],
            session_participants: [{ session_id: 'session-1', user_id: EYLUL, last_message_at: '2026-12-17T09:00:00.000Z' }],
        }),
    )
    state.db = db
    return db
}

// Eylül chats, the coworker stops on an approval its settings address to Can.
const approval = (approverId?: string) => ({
    event: 'agent.notification',
    kind: 'approval',
    agentId: 'freya',
    sessionId: 'engine-1',
    runId: 'run-1',
    message: 'Run the migration on the production database',
    timestamp: '2026-12-17T09:00:05.000Z',
    metadata: { toolCallId: 'call-1', toolName: 'request_approval', authorId: EYLUL, input: { approvals: [{ action: 'Run the migration on the production database' }], ...(approverId ? { approverId } : {}) } },
})

const { recordNotification } = await import('./notification.service')

beforeEach(() => {
    state.rung = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('an approval addressed to one member', () => {
    it('reaches that member alone, not the person in the chat', async () => {
        const db = world()
        expect(await recordNotification('token', approval(CAN) as never)).toEqual({ ok: true })
        expect(db.writes('notifications')[0].payload).toMatchObject({ recipients: { [CAN]: 'mine' } })
        expect(state.rung).toEqual([[CAN]])
        expect(db.writes('sessions')[0].payload).toMatchObject({ status: 'awaiting_approval' })
    })

    it('goes to the person in the chat when it names nobody', async () => {
        const db = world()
        await recordNotification('token', approval() as never)
        expect(recipientsOf(db)).toContain(EYLUL)
        expect(recipientsOf(db)).not.toContain(CAN)
    })

    it('goes to the person in the chat when its approver is no member of the workspace', async () => {
        const db = world()
        await recordNotification('token', approval('00000000-0000-4000-8000-00000000dead') as never)
        expect(recipientsOf(db)).toContain(EYLUL)
    })
})
