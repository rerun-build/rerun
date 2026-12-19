// One coworker's conversation, the Chief of Staff's conversation of the signed-in member, and a
// conversation of another workspace: what a test of a message's route acts on.
export const AGENT = '3f6c1d2e-4a5b-4c7d-8e9f-0a1b2c3d4e5f'
export const CHIEF = 'e49302bc-03b5-44d6-97f8-92a3b4c5d6e8'
export const BAKERIES = '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f'
export const CHIEF_MINE = 'f5a413cd-14c6-45e7-a809-a3b4c5d6e7f9'
export const ELSEWHERE = 'c271809a-e193-42b4-a5d6-708192a3b4c5'

const agentInBox = { workspace_id: 7, space_id: 'space-sales', engine_agent_id: 'scout' }

export const conversationTables = {
    spaces: [{ id: 'space-sales', workspace_id: 7, name: 'Sales', visibility: 'workspace', created_at: '2026-11-02T09:00:00.000Z' }],
    agents: [
        { id: AGENT, name: 'Scout', handle: 'scout', kind: 'coworker', ...agentInBox, disabled_at: null, disabled_reason: null, space: { visibility: 'workspace' } },
        { id: CHIEF, name: 'Chief of Staff', handle: null, kind: 'foreman', workspace_id: 7, space_id: null, engine_agent_id: 'foreman', disabled_at: null, disabled_reason: null, space: null },
        { id: 'agent-other-workspace', name: 'Intruder', handle: 'intruder', kind: 'coworker', workspace_id: 9, space_id: 'space-other', engine_agent_id: 'intruder', disabled_at: null, disabled_reason: null, space: { visibility: 'workspace' } },
    ],
    sessions: [
        { id: BAKERIES, agent_id: AGENT, engine_session_id: 'eng-bakeries', title: 'Bakeries in Lyon', status: 'working', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T08:40:00.000Z', agent: agentInBox },
        { id: CHIEF_MINE, agent_id: CHIEF, owner_user_id: 'user-ada', engine_session_id: 'eng-chief-ada', title: 'Your invoices coworker keeps failing', status: 'awaiting_question', kind: 'thread', source: 'schedule', updated_at: '2026-11-19T08:50:00.000Z', agent: { workspace_id: 7, kind: 'foreman', space_id: null, engine_agent_id: 'foreman' } },
        { id: ELSEWHERE, agent_id: 'agent-other-workspace', engine_session_id: 'eng-elsewhere', title: 'Bakeries of another company', status: 'idle', kind: 'thread', source: 'dashboard', updated_at: '2026-11-19T09:00:00.000Z', agent: { workspace_id: 9, space_id: 'space-other', engine_agent_id: 'intruder' } },
    ],
    space_members: [],
    users: [],
    workspaces: [{ id: 7, locale: null }],
    engine_pool: [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }],
}
