import { DEFAULT_ROLE_PERMISSIONS, enginePersonSchema } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: vi.fn(), getSessionWorkspace: vi.fn() }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: async () => 'cos-1' }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn(async (token: string | null) => (token === 'box-key' ? { workspaceId: 7 } : null)) }))

const { memberActor } = await import('@/app/api/_auth/access')
const { personRunIn, personRunParams } = await import('@/app/api/_auth/permissions')
const { POST } = await import('./route')

const MEMBER_B = '19910000-0000-4000-8000-00000000000b'
const STRANGER = '19910000-0000-4000-8000-0000000000ff'

let tables: Record<string, Record<string, unknown>[]>
let failing: string | null

beforeEach(() => {
    vi.stubEnv('FOREMAN_HUB_TOKEN_SECRET', 'test-secret')
    failing = null
    tables = {
        workspaces: [{ id: 7, organization_id: null, organization_settings: null }],
        workspace_members: [{ user_id: MEMBER_B, workspace_id: 7, role: 'member', role_id: null, box_scope: 'assigned', organization_staff: false, roleRow: null }],
        spaces: [
            { id: 'box-1', workspace_id: 7, visibility: 'restricted' },
            { id: 'box-2', workspace_id: 7, visibility: 'restricted' },
        ],
        space_members: [{ space_id: 'box-1', user_id: MEMBER_B, workspace_id: 7, access: 'manage' }],
        agents: [
            { id: 'a1', workspace_id: 7, kind: 'coworker', space_id: 'box-1', engine_agent_id: 'editor' },
            { id: 'a2', workspace_id: 7, kind: 'coworker', space_id: 'box-2', engine_agent_id: 'accountant' },
            { id: 'a3', workspace_id: 8, kind: 'coworker', space_id: 'box-9', engine_agent_id: 'elsewhere' },
            { id: 'cos-1', workspace_id: 7, kind: 'foreman', space_id: null, engine_agent_id: 'foreman' },
        ],
    }
    withServiceRole(fakeSupabase((table, calls) => (table === failing ? { data: null, error: { message: 'timeout', code: '57014' } } : tableResolver(tables)(table, calls))))
})
afterEach(() => vi.unstubAllEnvs())

const ask = (body: unknown, token = 'box-key') => POST(new Request('https://app.example/api/engines/person', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }))
const about = async (personId: string, agentId = 'editor') => {
    const response = await ask({ personId, agentId })
    expect(response.status).toBe(200)
    return enginePersonSchema.parse(await response.json())
}
const NOTHING = { computer: false, run: null }

describe('POST /api/engines/person', () => {
    it('refuses a key of no machine, and a question that names nobody', async () => {
        expect((await ask({ personId: MEMBER_B, agentId: 'editor' }, 'other')).status).toBe(401)
        expect((await ask({ personId: '', agentId: 'editor' })).status).toBe(400)
        expect((await ask({ agentId: 'editor' })).status).toBe(400)
    })

    it("answers what the person's own chat would be handed, without the token that speaks for them", async () => {
        const actor = await memberActor(7, MEMBER_B)
        const { hubToken, ...chat } = personRunIn(await personRunParams(actor!), 'manage')
        expect(hubToken).toBeTruthy()

        const response = await ask({ personId: MEMBER_B, agentId: 'editor' })
        const text = await response.text()
        expect(JSON.parse(text)).toEqual({ computer: true, run: chat })
        expect(text).not.toContain('hubToken')
        expect(text).not.toContain(hubToken!)
    })

    it('answers nothing for someone who left, or is a member of another workspace only', async () => {
        tables.workspace_members = [{ ...tables.workspace_members[0], workspace_id: 8 }]
        expect(await about(MEMBER_B)).toEqual(NOTHING)
        expect(await about(STRANGER)).toEqual(NOTHING)
    })

    it('follows a Box taken away, a coworker of another workspace, one that is gone', async () => {
        expect(await about(MEMBER_B, 'accountant')).toEqual(NOTHING)
        expect(await about(MEMBER_B, 'elsewhere')).toEqual(NOTHING)
        expect(await about(MEMBER_B, 'deleted')).toEqual(NOTHING)
        tables.space_members = []
        expect(await about(MEMBER_B)).toEqual(NOTHING)
    })

    it('follows a role made smaller, down to one that has no coworker work for it', async () => {
        const holding = (permissions: readonly string[]) => (tables.workspace_members = [{ ...tables.workspace_members[0], role_id: 'r1', roleRow: { id: 'r1', kind: 'custom', permissions } }])
        expect((await about(MEMBER_B)).run?.permissions).toContain('publishing.workspace')

        holding(['coworkers.use'])
        expect(await about(MEMBER_B)).toMatchObject({ computer: false, run: { permissions: ['coworkers.use'] } })

        holding(DEFAULT_ROLE_PERMISSIONS.viewer)
        expect(await about(MEMBER_B)).toEqual(NOTHING)
    })

    it('reaches the Chief of Staff, which sits in no Box', async () => {
        expect((await about(MEMBER_B, 'foreman')).run).toMatchObject({ brainReader: { id: MEMBER_B } })
    })

    // Postgres refuses to compare it, which would read as a hub to ask again.
    it('answers nothing for an id that is no account, whatever the database says', async () => {
        failing = 'workspace_members'
        expect(await about('nobody')).toEqual(NOTHING)
        expect(await about(`${MEMBER_B}'`)).toEqual(NOTHING)
    })

    it('never takes a read that failed for someone who left', async () => {
        for (const table of ['workspace_members', 'agents']) {
            failing = table
            expect((await ask({ personId: MEMBER_B, agentId: 'editor' })).status).toBe(503)
        }
    })
})
