import { mobileApi, type ConversationRoutineRuns } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { EngineRun, EngineSchedule } from '@/lib/engine/types'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

// RER-1295: the runs of the routines a conversation carries on, which the app folds between its messages.
const state = vi.hoisted(() => ({ ctx: null as WorkspaceContext | null }))
const engine = vi.hoisted(() => ({
    listSchedules: vi.fn<typeof import('@/lib/engine/client').listSchedules>(),
    listRuns: vi.fn<typeof import('@/lib/engine/client').listRuns>(),
}))

const MINE = '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f'
const ELSEWHERE = '7a2d3b5f-9c4e-4d6f-a081-2b3c4d5e6f70'

vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()), requireWorkspaceContext: async () => state.ctx }))
vi.mock('@/app/api/_auth/access', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/access')>()),
    assertSessionInWorkspace: async (id: string) => {
        if (id !== MINE) throw new AuthorizationError('sessionNotFound')
        return { id, agent_id: 'agent-scout', engine_session_id: 'eng-refunds', engine_agent_id: 'scout', updated_at: '2026-12-17T09:30:00.000Z', owner_user_id: null, archived_at: null }
    },
}))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: async () => ({ engineAgentId: 'scout', conn: { host: 'engine.test', apiKey: 'key' } }) }))

const schedule = (slug: string, conversationId: string | null): EngineSchedule => ({ slug, name: slug === 'refunds' ? 'AppSumo refund requests' : 'Weekly digest', description: '', enabled: true, cron: '*/10 * * * *', runAt: null, timezone: 'UTC', everyWeeks: null, weeksFrom: null, lastRunAt: null, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, kind: 'instruction', script: null, body: 'Check the refund requests.', conversationId, createdAt: '2026-12-17T09:30:00.000Z' })
const run = (id: string, startedAt: string, extra: Partial<EngineRun> = {}): EngineRun => ({ id, agentId: 'scout', sessionId: 'eng-refunds', status: 'done', stepCount: 2, usageJson: null, provider: null, model: null, triggerSource: 'schedule', triggerSlug: 'refunds', costMicros: null, inputTokens: null, outputTokens: null, cachedInputTokens: null, reasoningTokens: null, totalTokens: null, startedAt, finishedAt: startedAt, error: null, ...extra })

describe('the routines that carry on a conversation', { timeout: 30_000 }, () => {
    beforeEach(() => {
        state.ctx = contractContext(fakeSupabase(tableResolver({})))
        engine.listSchedules.mockReset()
        engine.listRuns.mockReset()
    })

    it('lists the runs of the routines created in it, oldest first, with what each found', async () => {
        engine.listSchedules.mockResolvedValue([schedule('refunds', 'eng-refunds'), schedule('digest', null)])
        engine.listRuns.mockResolvedValue([
            run('r3', '2026-12-17T10:00:00.000Z', { status: 'error', error: 'Gmail stopped answering' }),
            run('r2', '2026-12-17T09:50:00.000Z'),
            run('r1', '2026-12-17T09:40:00.000Z', { outcome: 'nothing_new' }),
            run('chat', '2026-12-17T09:45:00.000Z', { triggerSource: 'chat', triggerSlug: null }),
        ])
        const { GET } = await import('@/app/api/v1/conversations/[id]/routine-runs/route')
        const listed = await expectContract(mobileApi.listConversationRoutineRuns, await callRoute(GET, mobileApi.listConversationRoutineRuns, { params: { id: MINE } }))
        expect(listed).toEqual({
            routines: [
                {
                    slug: 'refunds',
                    name: 'AppSumo refund requests',
                    enabled: true,
                    nextRunAt: expect.any(String),
                    runs: [
                        { id: 'r1', at: '2026-12-17T09:40:00.000Z', outcome: 'nothing_new', error: null },
                        { id: 'r2', at: '2026-12-17T09:50:00.000Z', outcome: 'wrote', error: null },
                        { id: 'r3', at: '2026-12-17T10:00:00.000Z', outcome: 'failed', error: 'Gmail stopped answering' },
                    ],
                },
            ],
        })
        expect(engine.listRuns).toHaveBeenCalledWith(expect.anything(), 'scout', expect.objectContaining({ sessionId: 'eng-refunds' }))
    })

    it('shows as paused only a routine someone switched off, not a one-off that already ran', async () => {
        engine.listSchedules.mockResolvedValue([
            { ...schedule('refunds', 'eng-refunds'), enabled: false },
            { ...schedule('reminder', 'eng-refunds'), cron: null, runAt: '2026-12-17T10:00:00.000Z', lastRunAt: '2026-12-17T10:00:00.000Z', enabled: false },
        ])
        engine.listRuns.mockResolvedValue([])
        const { GET } = await import('@/app/api/v1/conversations/[id]/routine-runs/route')
        const listed = await expectContract(mobileApi.listConversationRoutineRuns, await callRoute(GET, mobileApi.listConversationRoutineRuns, { params: { id: MINE } }))
        expect((listed as ConversationRoutineRuns).routines.map(routine => [routine.slug, routine.enabled])).toEqual([
            ['refunds', false],
            ['reminder', true],
        ])
    })

    it('answers no routine for a conversation none carries on, without reading its runs', async () => {
        engine.listSchedules.mockResolvedValue([schedule('digest', null)])
        const { GET } = await import('@/app/api/v1/conversations/[id]/routine-runs/route')
        expect(await expectContract(mobileApi.listConversationRoutineRuns, await callRoute(GET, mobileApi.listConversationRoutineRuns, { params: { id: MINE } }))).toEqual({ routines: [] })
        expect(engine.listRuns).not.toHaveBeenCalled()
    })

    it('answers 404 for a conversation of another workspace', async () => {
        const { GET } = await import('@/app/api/v1/conversations/[id]/routine-runs/route')
        expect((await callRoute(GET, mobileApi.listConversationRoutineRuns, { params: { id: ELSEWHERE } })).status).toBe(404)
    })
})
