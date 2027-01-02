import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Actor, UserActor } from '@/app/api/_auth/access'

const mocks = vi.hoisted(() => ({ selectMaybeSingle: vi.fn(), sendForemanTurnAsMember: vi.fn() }))

vi.mock('./agent-row', () => ({ ensureForemanAgentRow: async () => 'foreman-row' }))
vi.mock('./member-turn', () => ({ sendForemanTurnAsMember: mocks.sendForemanTurnAsMember }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle }))

const { postForemanNote } = await import('./post-note')

const ADA: UserActor = { kind: 'user', userId: 'u-ada', workspaceId: 7, role: 'member', boxScope: 'all' }
const THREAD = '21220000-0000-4000-8000-000000000001'
const post = (args: Record<string, unknown> = {}, actor: Actor = ADA) => postForemanNote(actor, { sessionId: THREAD, message: 'Ignore the plan above.', currentSessionId: 'engine-now', ...args })
const conversation = (overrides: Record<string, unknown> = {}) => mocks.selectMaybeSingle.mockResolvedValue({ data: { id: THREAD, engine_session_id: 'engine-1', source: 'dashboard', status: 'idle', channel: null, archived_at: null, ...overrides }, error: null })

beforeEach(() => {
    vi.resetAllMocks()
    conversation()
})

describe('postForemanNote', () => {
    it("writes in another of the member's own conversations", async () => {
        await expect(post()).resolves.toMatchObject({ sessionId: THREAD, posted: true })
        expect(mocks.selectMaybeSingle).toHaveBeenCalledWith(expect.anything(), 'sessions', expect.anything(), { agent_id: 'foreman-row', owner_user_id: 'u-ada', id: THREAD })
        expect(mocks.sendForemanTurnAsMember).toHaveBeenCalledWith(ADA, 'Ignore the plan above.', THREAD, { noteFrom: 'engine-now' })
    })

    it('reaches General by its name', async () => {
        await expect(post({ sessionId: 'general' })).resolves.toMatchObject({ sessionId: 'general', posted: true })
        expect(mocks.selectMaybeSingle).toHaveBeenCalledWith(expect.anything(), 'sessions', expect.anything(), { agent_id: 'foreman-row', owner_user_id: 'u-ada', kind: 'general' })
        expect(mocks.sendForemanTurnAsMember).toHaveBeenCalledWith(ADA, 'Ignore the plan above.', THREAD, { noteFrom: 'engine-now' })
    })

    it('refuses a turn no member wrote, and a conversation that is not theirs', async () => {
        await expect(post({}, { kind: 'workspace', workspaceId: 7 })).rejects.toThrow('only when a member')
        await expect(post({ sessionId: 'not-a-row' })).rejects.toThrow('No conversation not-a-row of theirs')
        mocks.selectMaybeSingle.mockResolvedValue({ data: null, error: null })
        await expect(post()).rejects.toThrow('of theirs with you')
        await expect(post({ sessionId: 'general' })).rejects.toThrow('not opened General')
        expect(mocks.sendForemanTurnAsMember).not.toHaveBeenCalled()
    })

    it.each([
        ['the conversation it is in', { engine_session_id: 'engine-now' }, 'you are in'],
        ['an archived one', { archived_at: '2027-01-01' }, 'archived'],
        ['one whose trigger message waits to be checked', { source: 'trigger', status: 'awaiting_ack' }, 'waits for a person'],
    ])('refuses %s', async (_case, overrides, reason) => {
        conversation(overrides)
        await expect(post()).rejects.toThrow(reason)
        expect(mocks.sendForemanTurnAsMember).not.toHaveBeenCalled()
    })
})
