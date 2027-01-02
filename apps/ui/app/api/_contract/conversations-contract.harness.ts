import { appendAttachmentsRef, buildAttachmentsRef, contextTextPart, providerSwitchEntry } from '@rerun/contracts'
import { vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import type { BrainPageDetail } from '@/lib/engine/client'
import { pageOfMessages } from '@/lib/engine/message-page'
import type { EngineMessage, EngineRun, EngineSkillProposal } from '@/lib/engine/types'
import { contractContext, contractSessionUser } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, writeMethodOf, type FakeSupabase, type SupabaseResolver } from '@/test/supabase-fake'

type Tables = Database['public']['Tables']
export type Row<T extends keyof Tables> = Partial<Tables[T]['Row']>
type SessionWorkspace = Awaited<ReturnType<typeof import('@/supabase/session/getServerSession').getSessionWorkspace>>

// A conversation of the app: its transcript and the run behind it, the votes and the rules it
// offered, the inbox that points at it. The services run for real on a fake database and a fake
// engine; only what lies past them is replaced.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

const engine = vi.hoisted(() => ({
    getSessionMessages: vi.fn<typeof import('@/lib/engine/client').getSessionMessages>(),
    getSessionMessagePage: vi.fn<typeof import('@/lib/engine/client').getSessionMessagePage>(),
    listRuns: vi.fn<typeof import('@/lib/engine/client').listRuns>(),
    getRun: vi.fn<typeof import('@/lib/engine/client').getRun>(),
    getRunSteps: vi.fn<typeof import('@/lib/engine/client').getRunSteps>(),
    cancelRun: vi.fn<typeof import('@/lib/engine/client').cancelRun>(),
    listSkillProposals: vi.fn<typeof import('@/lib/engine/client').listSkillProposals>(),
    decideSkillProposal: vi.fn<typeof import('@/lib/engine/client').decideSkillProposal>(),
    createSchedule: vi.fn<typeof import('@/lib/engine/client').createSchedule>(),
    revertBrainPage: vi.fn<typeof import('@/lib/engine/client').revertBrainPage>(),
    chat: vi.fn<typeof import('@/lib/engine/client').chat>(),
    deleteSessionMessage: vi.fn<typeof import('@/lib/engine/client').deleteSessionMessage>(),
    supportsMessageEdit: vi.fn<typeof import('@/lib/engine/client').supportsMessageEdit>(),
    requireEngineCapabilities: vi.fn<typeof import('@/lib/engine/client').requireEngineCapabilities>(),
    supportsSessionArchive: vi.fn<typeof import('@/lib/engine/client').supportsSessionArchive>(),
    setSessionArchived: vi.fn<typeof import('@/lib/engine/client').setSessionArchived>(),
    deleteSession: vi.fn<typeof import('@/lib/engine/client').deleteSession>(),
    runHeldMessage: vi.fn<typeof import('@/lib/engine/client').runHeldMessage>(),
}))

vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
// Rerun Cloud has a team at the other end of a request; a self-hosted install has none.
const cloud = vi.hoisted(() => ({ featureRequests: true }))
vi.mock('@rerun/cloud/feature-requests', () => ({
    get FEATURE_REQUESTS_ENABLED() {
        return cloud.featureRequests
    },
}))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
vi.mock('@/supabase/session/getServerSession', async importOriginal => ({
    ...(await importOriginal<typeof import('@/supabase/session/getServerSession')>()),
    getAuthUser: async () => state.ctx?.authUser,
    getSessionWorkspace: async (): Promise<SessionWorkspace> => ({
        supabase: state.db!.client,
        user: contractSessionUser('user-ada', 7),
        workspaceRefused: false,
        membership: { role: 'admin', box_scope: 'all', organization_staff: false, notification_prefs: null },
        workspace: null,
    }),
}))

export const AGENT = '3f6c1d2e-4a5b-4c7d-8e9f-0a1b2c3d4e5f'
export const BAKERIES = '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f'
export const PRICING = '7a2d3b5f-9c4e-4d6f-a081-2b3c4d5e6f70'
export const DIGEST = '8b3e4c60-ad5f-4e70-b192-3c4d5e6f7081'
export const FOR_GRACE = '9c4f5d71-be60-4f81-a2a3-4d5e6f708192'
export const MORNING_RUN_1 = 'a05f6e82-cf71-4092-93b4-5e6f708192a3'
export const MORNING_RUN_2 = 'b1607f93-d082-41a3-84c5-6f708192a3b4'
export const ELSEWHERE = 'c271809a-e193-42b4-a5d6-708192a3b4c5'
export const FEEDBACK = 'd38291ab-f2a4-43c5-86e7-8192a3b4c5d6'
export const CHIEF = 'e49302bc-03b5-44d6-97f8-92a3b4c5d6e8'
export const CHIEF_MINE = 'f5a413cd-14c6-45e7-a809-a3b4c5d6e7f9'
export const CHIEF_GRACE = '06b524de-25d7-46f8-b91a-b4c5d6e7f80a'

export const agentInBox = { workspace_id: 7, space_id: 'space-sales', engine_agent_id: 'scout' }

const spaces: Row<'spaces'>[] = [{ id: 'space-sales', workspace_id: 7, name: 'Sales', visibility: 'workspace', created_at: '2026-11-02T09:00:00.000Z' }]

const agents: (Row<'agents'> & { space: Row<'spaces'> })[] = [
    { id: AGENT, name: 'Scout', handle: 'scout', kind: 'coworker', ...agentInBox, disabled_at: null, disabled_reason: null, routine_offer: { sessionId: BAKERIES, request: 'Find 10 bakeries in Lyon', offeredAt: '2026-11-19T08:41:00.000Z' }, space: { visibility: 'workspace' } },
    { id: CHIEF, name: 'Chief of Staff', handle: null, kind: 'foreman', workspace_id: 7, space_id: null, engine_agent_id: 'foreman', disabled_at: null, disabled_reason: null, space: null as never },
    { id: 'agent-other-workspace', name: 'Intruder', handle: 'intruder', kind: 'coworker', workspace_id: 9, space_id: 'space-other', engine_agent_id: 'intruder', disabled_at: null, disabled_reason: null, space: { visibility: 'workspace' } },
]

export const sessions: (Row<'sessions'> & { agent: Row<'agents'> })[] = [
    { id: BAKERIES, agent_id: AGENT, engine_session_id: 'eng-bakeries', title: 'Bakeries in Lyon', status: 'working', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T08:40:00.000Z', agent: agentInBox },
    { id: PRICING, agent_id: AGENT, engine_session_id: 'eng-pricing', title: 'Quote for Maison Perrin', status: 'awaiting_question', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T08:30:00.000Z', agent: agentInBox },
    { id: DIGEST, agent_id: AGENT, engine_session_id: 'eng-digest', title: 'Weekly lead digest', status: 'awaiting_ack', kind: 'thread', source: 'schedule', updated_at: '2026-11-19T07:00:00.000Z', agent: agentInBox },
    { id: FOR_GRACE, agent_id: AGENT, engine_session_id: 'eng-grace', title: 'Send the Q4 deck', status: 'awaiting_approval', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T06:00:00.000Z', agent: agentInBox },
    { id: CHIEF_MINE, agent_id: CHIEF, owner_user_id: 'user-ada', engine_session_id: 'eng-chief-ada', title: 'Your invoices coworker keeps failing', status: 'awaiting_question', kind: 'thread', source: 'schedule', updated_at: '2026-11-19T08:50:00.000Z', agent: { workspace_id: 7, kind: 'foreman', space_id: null, engine_agent_id: 'foreman' } },
    { id: CHIEF_GRACE, agent_id: CHIEF, owner_user_id: 'user-grace', engine_session_id: 'eng-chief-grace', title: 'Grace asked about the payroll', status: 'awaiting_question', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T08:55:00.000Z', agent: { workspace_id: 7, kind: 'foreman', space_id: null, engine_agent_id: 'foreman' } },
    { id: ELSEWHERE, agent_id: 'agent-other-workspace', engine_session_id: 'eng-elsewhere', title: 'Bakeries of another company', status: 'idle', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T09:00:00.000Z', agent: { workspace_id: 9, space_id: 'space-other', engine_agent_id: 'intruder' } },
]

export const notifications: Row<'notifications'>[] = [
    { id: 'n-pricing', agent_id: AGENT, engine_session_id: 'eng-pricing', kind: 'question', message: 'Which price list should I quote, the 2026 one or the summer promo?', metadata: { toolName: 'ask_user' }, recipients: { 'user-ada': 'mine' }, created_at: '2026-11-19T08:30:00.000Z' },
    { id: 'n-digest', agent_id: AGENT, engine_session_id: 'eng-digest', kind: 'info', message: '12 new leads this week, 3 of them in Villeurbanne.', metadata: { toolName: 'notify_user' }, recipients: { 'user-ada': 'followed' }, created_at: '2026-11-19T07:00:00.000Z' },
    { id: 'n-grace', agent_id: AGENT, engine_session_id: 'eng-grace', kind: 'approval', message: 'Send the Q4 deck to the board?', metadata: { toolName: 'request_approval' }, recipients: { 'user-grace': 'mine' }, created_at: '2026-11-19T06:00:00.000Z' },
    { id: 'n-chief-ada', agent_id: CHIEF, engine_session_id: 'eng-chief-ada', kind: 'question', message: 'Should I pause it until Monday?', metadata: { toolName: 'ask_user' }, recipients: { 'user-ada': 'mine' }, created_at: '2026-11-19T08:50:00.000Z' },
    { id: 'n-chief-grace', agent_id: CHIEF, engine_session_id: 'eng-chief-grace', kind: 'question', message: 'Which payroll month?', metadata: { toolName: 'ask_user' }, recipients: { 'user-grace': 'mine' }, created_at: '2026-11-19T08:55:00.000Z' },
    { id: 'n-skill', agent_id: AGENT, engine_session_id: 'eng-bakeries', kind: 'approval', message: 'Remember how to qualify a bakery?', metadata: { toolName: 'skill_propose' }, recipients: { 'user-ada': 'mine' }, created_at: '2026-11-19T08:41:00.000Z' },
    // Grace mentioned Ada in the pricing conversation, and Ada mentioned Grace: only the first is Ada's.
    { id: 'n-mention-ada', workspace_id: 7, agent_id: AGENT, engine_session_id: 'eng-pricing', event: 'member.mentioned', kind: 'info', message: '@ada can you check the price list?', metadata: { authorId: 'user-grace', authorName: 'Grace Hopper', agentName: 'Scout', boxName: 'Sales', conversationId: PRICING, messageId: 'engine-msg-m1' }, recipients: { 'user-ada': 'mentioned' }, read_at: null, created_at: '2026-11-19T08:45:00.000Z' },
    { id: 'n-mention-grace', workspace_id: 7, agent_id: AGENT, engine_session_id: 'eng-pricing', event: 'member.mentioned', kind: 'info', message: '@grace look', metadata: { authorId: 'user-ada', authorName: 'Ada Lovelace', agentName: 'Scout', boxName: 'Sales', conversationId: PRICING, messageId: null }, recipients: { 'user-grace': 'mentioned' }, read_at: null, created_at: '2026-11-19T08:46:00.000Z' },
    // The team wrote to Ada and to Grace: each reads their own, and one Ada closed is gone.
    { id: 'n-system-ada', workspace_id: 7, event: 'system.message', kind: 'info', message: 'You can now export a table to a spreadsheet.', metadata: { key: 'feature-request:1:shipped', title: 'Your request shipped: spreadsheet export', action: { label: "See what's new", destination: 'whats_new', url: null } }, recipients: { 'user-ada': 'workspace' }, read_at: null, created_at: '2026-11-19T08:50:00.000Z' },
    { id: 'n-system-ada-read', workspace_id: 7, event: 'system.message', kind: 'info', message: 'Closed already.', metadata: { key: 'message:1', title: 'Closed', action: null }, recipients: { 'user-ada': 'workspace' }, read_at: '2026-11-19T08:00:00.000Z', created_at: '2026-11-18T08:50:00.000Z' },
    { id: 'n-system-grace', workspace_id: 7, event: 'system.message', kind: 'info', message: 'For Grace.', metadata: { key: 'message:2', title: 'For Grace', action: null }, recipients: { 'user-grace': 'workspace' }, read_at: null, created_at: '2026-11-19T08:50:00.000Z' },
]

export const unseenRuns: Database['public']['Functions']['unseen_runs']['Returns'] = [
    { session_id: MORNING_RUN_2, agent_id: AGENT, source: 'schedule', slug: 'morning-prospects', title: 'Found 4 new bakeries', message: '4 bakeries added to the sheet.', run_count: 1, last_at: '2026-11-19T07:30:00.000Z', automation_name: null },
    { session_id: MORNING_RUN_1, agent_id: AGENT, source: 'schedule', slug: 'morning-prospects', title: 'Found 2 new bakeries', message: '2 bakeries added to the sheet.', run_count: 1, last_at: '2026-11-18T07:30:00.000Z', automation_name: null },
    { session_id: ELSEWHERE, agent_id: 'agent-other-workspace', source: 'dashboard', slug: null, title: 'Not for this inbox', message: 'Done.', run_count: 1, last_at: '2026-11-19T09:00:00.000Z', automation_name: null },
]

const messageFeedback: Row<'message_feedback'>[] = [
    { id: FEEDBACK, workspace_id: 7, session_id: BAKERIES, agent_id: AGENT, message_id: 'engine-msg-a2', rating: 'up', user_id: 'user-ada' },
    { id: 'e4930abc-03b5-44d6-97f8-92a3b4c5d6e7', workspace_id: 7, session_id: PRICING, agent_id: AGENT, message_id: 'engine-msg-x', rating: 'down', user_id: 'user-ada' },
]

export const tables = {
    spaces,
    agents,
    sessions,
    notifications,
    message_feedback: messageFeedback,
    space_members: [],
    users: [],
    workspaces: [{ id: 7, locale: null }],
    engine_pool: [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }],
    'rpc:unseen_runs': unseenRuns,
}

export const ATTACHMENT = 'chat-uploads/lq3x9k2a-AbC123-prospects.csv'

// What the engine keeps of one turn: the person's message with the context it appended, the answer
// streamed with its reasoning and its tool calls, the tool row holding their results, the model
// switch stored beside the answer, and the replies the model closed its next answer with.
export const transcript: EngineMessage[] = [
    {
        id: 'msg-u1',
        sessionId: 'eng-bakeries',
        role: 'user',
        contentJson: JSON.stringify([{ type: 'text', text: appendAttachmentsRef('Find bakeries in Lyon that are not in this list yet.', buildAttachmentsRef([ATTACHMENT])) }, contextTextPart('<memories>Ada sells to independent bakeries.</memories>')]),
        toolCallsJson: null,
        authorId: 'user-ada',
        createdAt: '2026-11-19T08:38:00.000Z',
    },
    {
        id: 'msg-a1',
        sessionId: 'eng-bakeries',
        role: 'assistant',
        contentJson: JSON.stringify([
            { type: 'reasoning', text: 'Read the list first, then search for the missing ones.' },
            { type: 'text', text: 'Reading your list, then searching.' },
            { type: 'tool-call', toolCallId: 'call-read', toolName: 'fs_read', input: { path: ATTACHMENT } },
            { type: 'tool-call', toolCallId: 'call-search', toolName: 'web_search', input: { query: 'boulangerie artisanale Lyon 7e' } },
            { type: 'tool-call', toolCallId: 'call-fetch', toolName: 'linkup_fetch', input: { url: 'https://www.pagesjaunes.fr/annuaire/lyon-69/boulangeries' } },
        ]),
        toolCallsJson: JSON.stringify([
            providerSwitchEntry({
                kind: 'switch',
                from: { connectionId: 'conn-claude', provider: 'claude', model: 'claude-sonnet-4-5', name: 'Claude Max' },
                to: { connectionId: 'conn-openrouter', provider: 'openrouter', model: 'openai/gpt-5', name: 'OpenRouter' },
                resetsAt: '2026-11-19T14:00:00.000Z',
            }),
        ]),
        createdAt: '2026-11-19T08:38:05.000Z',
    },
    {
        id: 'msg-t1',
        sessionId: 'eng-bakeries',
        role: 'tool',
        contentJson: JSON.stringify([
            { type: 'tool-result', toolCallId: 'call-read', toolName: 'fs_read', output: { type: 'text', value: 'name,city\n'.padEnd(20_000, 'Boulangerie Perrin,Lyon\n') } },
            { type: 'tool-result', toolCallId: 'call-search', toolName: 'web_search', output: { type: 'json', value: { results: [{ title: 'Boulangerie Saint-Louis', url: 'https://boulangerie-saint-louis.fr' }] } } },
            { type: 'tool-result', toolCallId: 'call-fetch', toolName: 'linkup_fetch', output: { type: 'error-text', value: 'Timed out after 30s' } },
        ]),
        toolCallsJson: null,
        createdAt: '2026-11-19T08:38:20.000Z',
    },
    {
        id: 'msg-a2',
        sessionId: 'eng-bakeries',
        role: 'assistant',
        contentJson: JSON.stringify([{ type: 'text', text: 'Boulangerie Saint-Louis is not in your list yet.' }]),
        toolCallsJson: JSON.stringify([{ toolCallId: 'call-replies', toolName: 'suggest_replies', input: { replies: ['Find 20 more', 'Add it to the sheet'] } }]),
        createdAt: '2026-11-19T08:38:30.000Z',
    },
]

export function run(overrides: Partial<EngineRun>): EngineRun {
    return {
        id: 'run-1',
        agentId: 'scout',
        sessionId: 'eng-bakeries',
        status: 'done',
        stepCount: 3,
        usageJson: null,
        provider: 'openrouter',
        model: 'openai/gpt-5',
        triggerSource: null,
        triggerSlug: null,
        costMicros: 12_400,
        inputTokens: 18_000,
        outputTokens: 900,
        cachedInputTokens: 12_000,
        reasoningTokens: 300,
        totalTokens: 18_900,
        startedAt: '2026-11-19T08:30:00.000Z',
        finishedAt: '2026-11-19T08:31:00.000Z',
        error: null,
        ...overrides,
    }
}

export const proposal: EngineSkillProposal = {
    id: 'prop-qualify',
    sessionId: 'eng-bakeries',
    toolCallId: 'call-propose',
    mode: 'create',
    slug: null,
    title: 'Qualify a bakery',
    summary: 'Check opening hours and reviews before adding a bakery.',
    instructions: ['Add a bakery only when it opens before 7am and has more than 50 reviews.'],
    status: 'proposed',
    appliedSlug: null,
    error: null,
    createdAt: '2026-11-19T08:41:00.000Z',
}

const revertedPage: BrainPageDetail = {
    page: {
        slug: 'pricing',
        title: 'Pricing',
        type: 'offering',
        hash: 'h-before',
        updatedAt: '2026-11-19T09:10:00.000Z',
        updatedBy: 'user:ada@atelier-nord.fr',
        tags: ['pricing'],
        createdBy: 'seed',
        spaceId: null,
        access: null,
        content: '# Pricing\n\nCroissants at 1.20 EUR wholesale.',
        sources: [],
        unconfirmed: [],
        links: [],
        backlinks: [],
    },
    revisions: [{ id: 'rev-1', slug: 'pricing', title: 'Pricing', hash: 'h-before', author: 'seed', proposalId: null, createdAt: '2026-11-12T09:00:00.000Z' }],
}

export function resetConversationsContract() {
    const rows = tableResolver(tables)
    const resolve: SupabaseResolver = (table, calls) => {
        if (table === 'message_feedback' && writeMethodOf(calls) === 'upsert') return { data: { id: FEEDBACK } }
        // An update that hands back its rows: none to copy for the shipped builds here.
        if (table === 'sessions' && writeMethodOf(calls) === 'update' && calls.some(call => call.method === 'select')) return { data: [] }
        // The answer to the routine offer takes it by an update that hands back the row it took.
        if (table === 'agents' && writeMethodOf(calls) === 'update') return { data: [{ id: AGENT }] }
        return rows(table, calls)
    }
    const db = fakeSupabase(resolve)
    state.db = db
    state.ctx = contractContext(db)
    for (const fn of Object.values(engine)) fn.mockReset()
    engine.getSessionMessages.mockResolvedValue(transcript)
    engine.getSessionMessagePage.mockImplementation(async (_conn, _agent, _session, query) => pageOfMessages(transcript, query))
    engine.listRuns.mockResolvedValue([run({ id: 'run-1', status: 'done' }), run({ id: 'run-2', status: 'running', startedAt: '2026-11-19T08:38:00.000Z', finishedAt: null })])
    engine.getRun.mockResolvedValue(run({ id: 'run-2', status: 'running', stepCount: 0 }))
    engine.getRunSteps.mockResolvedValue([])
    engine.cancelRun.mockResolvedValue()
    engine.listSkillProposals.mockResolvedValue([proposal])
    engine.decideSkillProposal.mockResolvedValue({ ...proposal, status: 'accepted' })
    engine.createSchedule.mockResolvedValue({ slug: 'find-10-bakeries-in-lyon' } as never)
    engine.revertBrainPage.mockResolvedValue(revertedPage)
    engine.supportsMessageEdit.mockResolvedValue(true)
    engine.deleteSessionMessage.mockResolvedValue(['msg-u1'])
}

export { cloud, engine, state }
