import { beforeEach, describe, expect, it, vi } from 'vitest'

const WORKSPACE = 31
const CONN = { baseUrl: 'https://engine.test', apiKey: null, workspaceId: WORKSPACE }

const mocks = vi.hoisted(() => ({ getAgent: vi.fn(), listMentionMembers: vi.fn(), selectWorkspaceMembers: vi.fn() }))

vi.mock('@/app/api/_actions/agent.actions', () => ({ updateAgentConfigAction: vi.fn() }))
vi.mock('@/app/api/_auth/access', () => ({ actorFromContext: () => ({}) }))
vi.mock('@/app/api/_auth/ownership', () => ({ earliestAdminFirst: (rows: unknown[]) => rows[0], requireWorkspaceContext: async () => ({ workspace: { id: 31 }, userId: 'user-client' }) }))
vi.mock('@/app/api/_auth/workspace-members', () => ({ selectWorkspaceMembers: mocks.selectWorkspaceMembers }))
vi.mock('@/app/api/_services/approver.service', () => ({ heldApprover: async (_conn: unknown, _engineAgentId: string, approver: unknown) => approver }))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: async () => ({ conn: { baseUrl: 'https://engine.test', apiKey: null, workspaceId: 31 }, engineAgentId: 'freya' }) }))
vi.mock('@/app/api/_services/mention.service', () => ({ listMentionMembers: mocks.listMentionMembers }))
vi.mock('@/lib/engine/client', () => ({ getAgent: mocks.getAgent, supportsApprover: async () => true }))
vi.mock('@/lib/workspace/features.server', () => ({ requireCoworkerConfigContext: async () => ({ workspace: { id: 31 } }) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
// The organization's team answers to its brand in the workspace it runs, its clients to their own name.
vi.mock('@/app/api/_services/members.service', () => ({
    resolveWorkspaceIdentities: async (_db: unknown, workspaceId: number, ids: string[]) =>
        new Map(ids.map(id => [id, id === 'user-staff' && workspaceId === 31 ? { id: 'organization', email: null, name: 'Northwind Studio', avatarUrl: 'https://cdn.test/northwind.png' } : { id, email: null, name: 'Can Demir', avatarUrl: 'https://cdn.test/can.png' }])),
}))

const { getApproverChoicesAction, getAwaitedApproverAction } = await import('./approver.actions')

const approvedBy = (id: string, name: string) => mocks.getAgent.mockResolvedValue({ config: { approver: { id, name } } })

beforeEach(() => {
    mocks.getAgent.mockReset()
    mocks.listMentionMembers.mockReset().mockResolvedValue([
        { id: 'user-can', name: 'Can', avatarUrl: null, canSee: true },
        { id: 'user-out', name: 'Robin', avatarUrl: null, canSee: false },
    ])
    mocks.selectWorkspaceMembers.mockReset().mockResolvedValue({ data: [{ user_id: 'user-can', role: 'admin' }], error: null })
})

describe('who may approve for a coworker', () => {
    it('is whoever reaches its Box, the owner marked', async () => {
        expect(await getApproverChoicesAction('agent-1')).toEqual({ supported: true, members: [{ id: 'user-can', name: 'Can', photo: null, owner: true }] })
    })

    it('fails when the members cannot be read, instead of offering nobody', async () => {
        mocks.listMentionMembers.mockRejectedValueOnce(new Error('no access'))
        await expect(getApproverChoicesAction('agent-1')).rejects.toThrow('no access')
        mocks.selectWorkspaceMembers.mockResolvedValue({ data: null, error: { message: 'database down' } })
        await expect(getApproverChoicesAction('agent-1')).rejects.toThrow('database down')
    })
})

describe('the member a card waits on', () => {
    it('is shown with the name and photo the workspace knows them by', async () => {
        approvedBy('user-can', 'Can')
        expect(await getAwaitedApproverAction('agent-1', 'user-can')).toEqual({ name: 'Can Demir', photo: 'https://cdn.test/can.png' })
        expect(mocks.getAgent).toHaveBeenCalledWith(CONN, 'freya')
    })

    it('is shown as the brand when they are of the organization that runs the workspace', async () => {
        approvedBy('user-staff', 'Sam')
        expect(await getAwaitedApproverAction('agent-1', 'user-staff')).toEqual({ name: 'Northwind Studio', photo: 'https://cdn.test/northwind.png' })
    })

    it('is nobody when the card names someone the coworker no longer waits on', async () => {
        approvedBy('user-can', 'Can')
        expect(await getAwaitedApproverAction('agent-1', 'user-staff')).toBeNull()
    })
})
