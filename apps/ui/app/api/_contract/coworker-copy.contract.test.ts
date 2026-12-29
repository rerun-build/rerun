import { mobileApi, type AgentShareInclude, type AgentSharePlan } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// « Send the coworker » in the mobile app: what a copy would carry, then the link that hands it over.
const SCOUT = '8d4e2a1f-3b6c-4d7e-9a8b-1c2d3e4f5a6b'
const PENNY = '5a6b7c8d-1e2f-4a3b-9c4d-5e6f7a8b9c0d'
const STRANGER = 'e1d2c3b4-a5f6-4e7d-8c9b-0a1b2c3d4e5f'
const NOT_MINE_TO_SHARE = '3f2e1d0c-9b8a-4f7e-8d6c-5b4a3f2e1d0c'
const LINK = 'https://app.rerun.build/s/q8w2e4r6t'
const PLAN: AgentSharePlan = {
    agentName: 'Scout',
    contents: { memories: { count: 12, bytes: 4_096 }, database: { count: 1, bytes: 65_536 }, files: { count: 0, bytes: 0 } },
    warnings: ['The Box database and the Box shared files stay here: a copy starts with an empty one.'],
    envKeyCount: 2,
    mcpAuthCount: 1,
    calls: [],
}

const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, created: [] as { agentRowIds: string[]; include: AgentShareInclude }[] }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/app/api/_auth/permissions', async importOriginal => {
    const { AuthorizationError } = await import('@/app/api/_auth/errors')
    const { MissingPermissionError } = await import('@/app/api/_auth/access')
    return {
        ...(await importOriginal<typeof import('@/app/api/_auth/permissions')>()),
        assertPermissionOnAgent: async (agentId: string) => {
            if (agentId === NOT_MINE_TO_SHARE) throw new MissingPermissionError('coworkers.share')
            if (agentId !== SCOUT && agentId !== PENNY) throw new AuthorizationError('coworkerNotFound')
            return { agent: { workspace_id: 7 } }
        },
    }
})
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/agents/share-create', () => ({
    planAgentShare: async () => PLAN,
    createAgentShare: async (_supabase: unknown, input: { agentRowIds: string[]; include: AgentShareInclude }) => {
        state.created.push({ agentRowIds: input.agentRowIds, include: input.include })
        return { token: 'q8w2e4r6t', url: LINK, warnings: [], reused: state.created.length > 1 }
    },
}))

describe('sending a coworker from the mobile app', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.db = withServiceRole(fakeSupabase(tableResolver({})))
        state.ctx = contractContext(state.db)
        state.created = []
    })

    it('reads what a copy would carry, a stranger reads nothing', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/copy/route')
        expect(await expectContract(mobileApi.planCoworkerCopy, await callRoute(GET, mobileApi.planCoworkerCopy, { params: { id: SCOUT } }))).toEqual(PLAN)
        await expectContract(mobileApi.planCoworkerCopy, await callRoute(GET, mobileApi.planCoworkerCopy, { params: { id: STRANGER } }), 404)
    })

    it('makes the link with the data picked, then hands the same one back', async () => {
        const { POST } = await import('@/app/api/v1/agents/[id]/copy/route')
        const include = { memories: true, database: false, files: false }
        expect(await expectContract(mobileApi.createCoworkerCopyLink, await callRoute(POST, mobileApi.createCoworkerCopyLink, { params: { id: SCOUT }, body: { include } }))).toEqual({ url: LINK, warnings: [], reused: false })
        expect(await expectContract(mobileApi.createCoworkerCopyLink, await callRoute(POST, mobileApi.createCoworkerCopyLink, { params: { id: SCOUT }, body: { include } }))).toMatchObject({ reused: true })
        expect(state.created).toEqual([
            { agentRowIds: [SCOUT], include },
            { agentRowIds: [SCOUT], include },
        ])
        await expectContract(mobileApi.createCoworkerCopyLink, await callRoute(POST, mobileApi.createCoworkerCopyLink, { params: { id: STRANGER }, body: { include } }), 404)
    })

    it('puts several coworkers behind one link, and none when one of them is not theirs to share', async () => {
        const { POST } = await import('@/app/api/v1/coworker-copies/route')
        const include = { memories: false, database: false, files: false }
        expect(await expectContract(mobileApi.createTeamCopyLink, await callRoute(POST, mobileApi.createTeamCopyLink, { body: { agentIds: [SCOUT, PENNY], include } }))).toMatchObject({ url: LINK })
        await expectContract(mobileApi.createTeamCopyLink, await callRoute(POST, mobileApi.createTeamCopyLink, { body: { agentIds: [SCOUT, NOT_MINE_TO_SHARE], include } }), 403)
        expect(state.created).toEqual([{ agentRowIds: [SCOUT, PENNY], include }])
    })

    it('refuses a member who may not share the coworker, so the app shows its stats only', async () => {
        const { GET, POST } = await import('@/app/api/v1/agents/[id]/copy/route')
        await expectContract(mobileApi.planCoworkerCopy, await callRoute(GET, mobileApi.planCoworkerCopy, { params: { id: NOT_MINE_TO_SHARE } }), 403)
        const include = { memories: false, database: false, files: false }
        await expectContract(mobileApi.createCoworkerCopyLink, await callRoute(POST, mobileApi.createCoworkerCopyLink, { params: { id: NOT_MINE_TO_SHARE }, body: { include } }), 403)
        expect(state.created).toEqual([])
    })
})
