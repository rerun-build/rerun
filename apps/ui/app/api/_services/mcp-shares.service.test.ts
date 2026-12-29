import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import type { Actor } from '@/app/api/_auth/access'

const mocks = vi.hoisted(() => ({
    createAgentShare: vi.fn(),
    planAgentShare: vi.fn(),
    listWorkspaceShares: vi.fn(),
    revokeAgentShare: vi.fn(),
}))

vi.mock('@/supabase/session/getServerSession', () => ({ getServerSession: vi.fn(), getSessionWorkspace: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/agents/share-create', () => ({ createAgentShare: mocks.createAgentShare, planAgentShare: mocks.planAgentShare }))
vi.mock('@/lib/agents/share-read', () => ({ listWorkspaceShares: mocks.listWorkspaceShares, revokeAgentShare: mocks.revokeAgentShare }))

const { dispatchShareTool } = await import('./mcp-shares.service')

const WORKSPACE_ID = 7
const MEMBER_ID = 'member-1'
const FOUNDER_ID = 'founder-1'
const AGENT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_AGENT_ID = '44444444-4444-4444-8444-444444444444'
const SPACE_ID = '22222222-2222-4222-8222-222222222222'
const SHARE_ID = '33333333-3333-4333-8333-333333333333'

const MEMBER: Actor = { kind: 'user', userId: MEMBER_ID, workspaceId: WORKSPACE_ID, role: 'member', boxScope: 'all' }
const API_KEY: Actor = { kind: 'workspace', workspaceId: WORKSPACE_ID }

type Box = { visibility?: 'workspace' | 'restricted'; grant?: 'use' | 'manage' | null }

function database({ visibility = 'workspace', grant = null }: Box = {}) {
    const db = fakeSupabase((table, calls) => {
        const single = calls.some(call => call.method === 'maybeSingle' || call.method === 'single')
        if (table === 'agents') return single ? { data: { workspace_id: WORKSPACE_ID, space_id: SPACE_ID, engine_agent_id: 'engine-1' } } : { data: [{ id: AGENT_ID }] }
        if (table === 'spaces') return single ? { data: { id: SPACE_ID, workspace_id: WORKSPACE_ID, visibility } } : { data: [{ id: SPACE_ID, workspace_id: WORKSPACE_ID, visibility }] }
        if (table === 'space_members') return single ? { data: grant ? { access: grant } : null } : { data: grant ? [{ space_id: SPACE_ID, access: grant }] : [] }
        if (table === 'agent_share_teammates') return { data: [] }
        if (table === 'agent_shares') return { data: single ? { id: SHARE_ID, source_agent_id: AGENT_ID } : [] }
        if (table === 'workspace_members') return { data: [{ user_id: FOUNDER_ID, role: 'admin' }] }
        return undefined
    })
    withServiceRole(db)
    return db
}

function share(...agentIds: string[]) {
    const [first] = agentIds
    return { id: `share-${agentIds.join('+')}`, url: `https://app.rerun.build/s/${first}`, coworkers: agentIds.map(agentId => ({ agentId, name: agentId })), createdAt: '2026-11-05', installCount: 0, include: {} }
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.createAgentShare.mockResolvedValue({ token: 'tok', url: 'https://app.rerun.build/s/tok', warnings: [], reused: false })
    mocks.planAgentShare.mockResolvedValue({ agentName: 'Scout', contents: [], envKeyCount: 0, mcpAuthCount: 0, warnings: [], calls: [] })
    mocks.listWorkspaceShares.mockResolvedValue([share(AGENT_ID), share(OTHER_AGENT_ID)])
})

describe('dispatchShareTool for a member', () => {
    it('answers a coworker of a Box they do not reach as if it did not exist', async () => {
        database({ visibility: 'restricted' })

        await expect(dispatchShareTool(MEMBER, 'create_agent_share', { agentId: AGENT_ID })).rejects.toThrow('Coworker not found')
        await expect(dispatchShareTool(MEMBER, 'plan_agent_share', { agentId: AGENT_ID })).rejects.toThrow('Coworker not found')
        expect(mocks.createAgentShare).not.toHaveBeenCalled()
        expect(mocks.planAgentShare).not.toHaveBeenCalled()
    })

    it('refuses to share a coworker of a Box they only use', async () => {
        database()

        await expect(dispatchShareTool(MEMBER, 'create_agent_share', { agentId: AGENT_ID })).rejects.toThrow('Only an admin or a manager of this Box can do this')
        expect(mocks.createAgentShare).not.toHaveBeenCalled()
    })

    it('shares a coworker of a Box they manage, in their own name', async () => {
        database({ grant: 'manage' })

        await dispatchShareTool(MEMBER, 'create_agent_share', { agentId: AGENT_ID })

        expect(mocks.createAgentShare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ agentRowIds: [AGENT_ID], workspaceId: WORKSPACE_ID, userId: MEMBER_ID }))
    })

    it('lists only the links of the coworkers they manage', async () => {
        database({ grant: 'manage' })

        const result = (await dispatchShareTool(MEMBER, 'list_agent_shares', {})) as { shares: { agentId: string }[]; activeCount: number }

        expect(result.shares.map(entry => entry.agentId)).toEqual([AGENT_ID])
        expect(result.activeCount).toBe(1)
    })

    it('hides a link that also carries a coworker they do not manage', async () => {
        database({ grant: 'manage' })
        mocks.listWorkspaceShares.mockResolvedValue([share(AGENT_ID, OTHER_AGENT_ID), share(AGENT_ID)])

        const result = (await dispatchShareTool(MEMBER, 'list_agent_shares', {})) as { shares: { shareId: string }[] }

        expect(result.shares.map(entry => entry.shareId)).toEqual([`share-${AGENT_ID}`])
    })

    it('cannot revoke the link of a coworker they do not reach', async () => {
        database({ visibility: 'restricted' })

        await expect(dispatchShareTool(MEMBER, 'revoke_agent_share', { shareId: SHARE_ID, confirm: true })).rejects.toThrow('Coworker not found')
        expect(mocks.revokeAgentShare).not.toHaveBeenCalled()
    })
})

describe('dispatchShareTool for an API key', () => {
    it('reaches every coworker and signs a link with the founder', async () => {
        database({ visibility: 'restricted' })

        await dispatchShareTool(API_KEY, 'create_agent_share', { agentId: AGENT_ID })

        expect(mocks.createAgentShare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: FOUNDER_ID }))
    })

    it('puts several coworkers under one link, and asks before their data leaves', async () => {
        database()

        await expect(dispatchShareTool(API_KEY, 'create_agent_share', { agentIds: [AGENT_ID, OTHER_AGENT_ID], include: { memories: true } })).rejects.toThrow('the memories of these 2 coworkers')
        await dispatchShareTool(API_KEY, 'create_agent_share', { agentIds: [AGENT_ID, OTHER_AGENT_ID, AGENT_ID] })

        expect(mocks.createAgentShare).toHaveBeenCalledOnce()
        expect(mocks.createAgentShare).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ agentRowIds: [AGENT_ID, OTHER_AGENT_ID] }))
    })

    it('refuses an empty list, a bad id and both ways at once', async () => {
        database()

        await expect(dispatchShareTool(API_KEY, 'create_agent_share', { agentIds: [] })).rejects.toThrow('1 to 20')
        await expect(dispatchShareTool(API_KEY, 'create_agent_share', { agentIds: ['scout'] })).rejects.toThrow('1 to 20')
        await expect(dispatchShareTool(API_KEY, 'create_agent_share', { agentId: AGENT_ID, agentIds: [OTHER_AGENT_ID] })).rejects.toThrow('not both')
    })

    it('says who the link carries, the first one where a single coworker was read before', async () => {
        database()
        mocks.listWorkspaceShares.mockResolvedValue([share(AGENT_ID, OTHER_AGENT_ID)])

        const result = (await dispatchShareTool(API_KEY, 'list_agent_shares', {})) as { shares: { agentId: string; coworkers: { agentId: string }[] }[] }

        expect(result.shares[0].agentId).toBe(AGENT_ID)
        expect(result.shares[0].coworkers.map(coworker => coworker.agentId)).toEqual([AGENT_ID, OTHER_AGENT_ID])
    })

    it('lists every link of the workspace', async () => {
        database()

        const result = (await dispatchShareTool(API_KEY, 'list_agent_shares', {})) as { activeCount: number }

        expect(result.activeCount).toBe(2)
    })
})
