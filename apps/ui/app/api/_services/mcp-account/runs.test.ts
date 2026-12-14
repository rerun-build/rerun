import { describe, expect, it, vi, beforeEach } from 'vitest'

import { getRun, getRunTools } from '@/lib/engine/client'

import { resolveAgentTarget } from '../chat.service'
import { runTools } from './runs'

vi.mock('@/lib/engine/client')
vi.mock('../chat.service', () => ({ ensureSessionRow: vi.fn(), resolveAgentTarget: vi.fn() }))
vi.mock('../notification-audience.service', () => ({ recordSessionParticipant: vi.fn() }))
vi.mock('@/lib/chat/start-chat', () => ({ refusedAsArchived: vi.fn(), startChat: vi.fn() }))
vi.mock('@/lib/foreman/member-turn', () => ({ sendForemanTurnAsMember: vi.fn() }))
vi.mock('@/lib/workspace/features.server', () => ({ turnRulesFor: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))
vi.mock('@/app/api/_auth/access', () => ({
    assertAgentInWorkspace: vi.fn(),
    assertRunInReach: vi.fn(),
    callableEngineAgentIds: vi.fn(),
    runSessionsInReach: vi.fn(async () => ({ inReach: () => true })),
}))

const actor = { kind: 'workspace', workspaceId: 7 } as const

function readRun(args: Record<string, unknown>) {
    return runTools.get_run({ actor, workspaceId: 7, args: { agentId: 'agent-own', runId: 'run-1', ...args }, followerId: null, listConnections: vi.fn() })
}

describe('get_run', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'eng-own' } as never)
        vi.mocked(getRunTools).mockResolvedValue([
            { stepNumber: 1, toolName: 'shell_exec', inputJson: '{}', resultJson: '{}', isError: 0, durationMs: null, createdAt: '2026-12-12T12:45:00.000Z' },
            { stepNumber: 1, toolName: 'skill_read', inputJson: '{}', resultJson: '{}', isError: 0, durationMs: null, createdAt: '2026-12-12T12:47:30.000Z' },
        ] as never)
    })

    it('tells how many tools a running turn already called and when the last one finished, before its steps and tokens land', async () => {
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'running', sessionId: 's-1', stepCount: 0, inputTokens: null, output: null, toolCallCount: 2, lastToolCallAt: '2026-12-12T12:47:30.000Z' } as never)

        const read = await readRun({})

        expect(read).toMatchObject({ status: 'running', steps: 0, toolCallsSoFar: 2, lastToolCallAt: '2026-12-12T12:47:30.000Z', note: expect.stringContaining('subscription') })
        expect(read).not.toHaveProperty('toolCalls')
        expect(getRunTools).not.toHaveBeenCalled()
    })

    it('says nothing of the progress of a running turn on an engine that does not count its calls', async () => {
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'running', sessionId: 's-1', stepCount: 0, inputTokens: null, output: null } as never)

        await expect(readRun({})).resolves.not.toHaveProperty('toolCallsSoFar')
    })

    it('reads no tool call of a finished run unless asked', async () => {
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'done', sessionId: 's-1', stepCount: 1, inputTokens: 500, output: 'Done.', toolCallCount: 2, lastToolCallAt: '2026-12-12T12:47:30.000Z' } as never)

        await expect(readRun({})).resolves.not.toHaveProperty('toolCallsSoFar')
        expect(getRunTools).not.toHaveBeenCalled()

        await expect(readRun({ includeToolCalls: true })).resolves.toMatchObject({ toolCalls: [{ tool: 'shell_exec' }, { tool: 'skill_read' }] })
    })
})
