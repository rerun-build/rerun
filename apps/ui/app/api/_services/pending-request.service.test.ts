import { DEFAULT_WORKSPACE_SETTINGS, type SkillProposal } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HistoryMessage } from '@/lib/chat/engine-history'
import { fakeSupabase } from '@/test/supabase-fake'

const state = vi.hoisted(() => ({ credits: false, db: null as ReturnType<typeof import('@/test/supabase-fake').fakeSupabase> | null }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client ?? {} }))
vi.mock('@/lib/workspace/features.server', () => ({ workspaceFeaturesOf: async () => ({ ...DEFAULT_WORKSPACE_SETTINGS.features, credits: state.credits }) }))
vi.mock('@/app/api/_services/chat.service', () => ({ getSessionEngineContext: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ getSessionMessagePage: vi.fn(), listSkillProposals: vi.fn() }))

const { pendingRequestIn } = await import('./pending-request.service')

const asking = (toolName: string, input: Record<string, unknown>, output?: unknown) => [{ id: 'm1', role: 'assistant', parts: [{ type: 'text', text: 'Before I go on' }, { type: `tool-${toolName}`, toolName, toolCallId: 'call-1', state: output ? 'output-available' : 'input-available', input, output }] }] as unknown as HistoryMessage[]
const spend = asking('request_spend', { purpose: 'Leads', calls: [] }, { quote: { totalMicros: 1_000, lines: [], creditLeftMicros: 5_000 } })
const conversation = { workspaceId: 7, sessionId: 's1', messages: spend }
const proposal = { id: 'p1', status: 'proposed', createdAt: '2026-12-29T10:00:00.000Z' } as SkillProposal

beforeEach(() => {
    state.credits = false
    state.db = fakeSupabase((table, calls) => (table === 'sessions' && calls.some(call => call.method === 'update') ? { data: [{ id: 's1' }] } : undefined))
})

describe('a conversation waiting on a spend', () => {
    it('stops asking for someone once the organization closed the credits', async () => {
        const { peek, settled } = await pendingRequestIn(conversation)

        expect(peek.pending).toBeNull()
        expect(settled).toBe(true)
        const [write] = state.db!.writes('sessions')
        expect(write.payload).toEqual({ status: 'idle' })
        expect(write.filters.filter(filter => filter.method === 'eq').map(filter => filter.args)).toEqual([['id', 's1'], ['status', 'awaiting_approval']])
    })

    it('keeps waiting while the credits are open', async () => {
        state.credits = true
        const { peek, settled } = await pendingRequestIn(conversation)

        expect(peek.pending?.kind).toBe('spend')
        expect(settled).toBe(false)
        expect(state.db!.writes('sessions')).toEqual([])
    })

    it('keeps waiting on a skill proposed in the same conversation', async () => {
        expect((await pendingRequestIn({ ...conversation, proposal })).settled).toBe(false)
        expect((await pendingRequestIn({ ...conversation, proposalWaits: async () => true })).settled).toBe(false)
        expect(state.db!.writes('sessions')).toEqual([])
    })

    it('leaves a conversation that waits on anything else', async () => {
        const { peek, settled } = await pendingRequestIn({ ...conversation, messages: asking('ask_user', { questions: [{ question: 'Which city?' }] }) })

        expect(peek.pending?.kind).toBe('question')
        expect(settled).toBe(false)
        expect(state.db!.writes('sessions')).toEqual([])
    })
})
