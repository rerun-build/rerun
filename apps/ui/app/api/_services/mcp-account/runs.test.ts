import { describe, expect, it, vi, beforeEach } from 'vitest'

import { getRun, getRunTools, listRuns } from '@/lib/engine/client'
import { refusedAsArchived, startChat } from '@/lib/chat/start-chat'
import { waitingCardIn } from '@/lib/foreman/inbox-tools'
import { sendForemanTurnAsMember } from '@/lib/foreman/member-turn'
import { assertAgentInWorkspace, coworkerRowIdsOf } from '@/app/api/_auth/access'

import { ensureSessionRow, resolveAgentTarget } from '../chat.service'
import { runTools } from './runs'

vi.mock('@/lib/engine/client')
vi.mock('../chat.service', () => ({ ensureSessionRow: vi.fn(), resolveAgentTarget: vi.fn() }))
vi.mock('../notification-audience.service', () => ({ recordSessionParticipant: vi.fn() }))
vi.mock('@/lib/chat/start-chat', () => ({ QUEUED_RETRY_DELAYS_MS: [], refusedAsArchived: vi.fn(), startChat: vi.fn() }))
vi.mock('@/lib/foreman/member-turn', () => ({ sendForemanTurnAsMember: vi.fn() }))
vi.mock('@/lib/foreman/inbox-tools', () => ({ waitingCardIn: vi.fn() }))
vi.mock('@/lib/webhooks/payload', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/webhooks/payload')>()), webhookOrigin: vi.fn(async () => 'https://app.test') }))
vi.mock('@/lib/workspace/features.server', () => ({ turnRulesFor: vi.fn(async () => ({})) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', async () => {
    const access = await import('@/app/api/_auth/access')
    return { personRunParams: async (actor: never) => ({ callableAgentIds: await access.callableEngineAgentIds(actor) }), personRunIn: <T,>(person: T) => person }
})
vi.mock('@/app/api/_auth/access', () => ({
    assertAgentInWorkspace: vi.fn(),
    assertRunInReach: vi.fn(),
    callableEngineAgentIds: vi.fn(),
    coworkerRowIdsOf: vi.fn(async () => new Map()),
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

    it('names the coworker that called the run and its conversation by their ids in the app', async () => {
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'done', sessionId: 's-1', stepCount: 1, output: 'Done.', starterKind: 'coworker', starterId: 'eng-alice', originAgentId: 'eng-alice', originSessionId: 's-alice' } as never)
        vi.mocked(coworkerRowIdsOf).mockResolvedValueOnce(new Map([['eng-alice', 'row-alice']]))

        await expect(readRun({})).resolves.toMatchObject({ starter: { kind: 'coworker', id: 'row-alice' }, originAgentId: 'row-alice', originSessionId: 's-alice' })
        expect(coworkerRowIdsOf).toHaveBeenCalledWith(actor, ['eng-alice', 'eng-alice'])
    })

    it('says null for who started a run from an engine that does not record it', async () => {
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'done', sessionId: 's-1', stepCount: 1, output: 'Done.' } as never)

        await expect(readRun({})).resolves.toMatchObject({ starter: null, originAgentId: null, originSessionId: null })
    })

    it('reads no tool call of a finished run unless asked', async () => {
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'done', sessionId: 's-1', stepCount: 1, inputTokens: 500, output: 'Done.', toolCallCount: 2, lastToolCallAt: '2026-12-12T12:47:30.000Z' } as never)

        await expect(readRun({})).resolves.not.toHaveProperty('toolCallsSoFar')
        expect(getRunTools).not.toHaveBeenCalled()

        await expect(readRun({ includeToolCalls: true })).resolves.toMatchObject({ toolCalls: [{ tool: 'shell_exec' }, { tool: 'skill_read' }] })
    })
})

describe('send_message', () => {
    const member = { kind: 'user', userId: 'u-1', workspaceId: 7, role: 'admin', boxScope: 'all' } as const
    const finished = { id: 'run-1', status: 'success', sessionId: 'engine-s-1', stepCount: 3, inputTokens: 900, output: 'Reconnecte Figma avec la carte ci-dessous.' }
    const serviceCard = { kind: 'service', toolCallId: 'call-1', ask: 'Reconnecte Figma avec la carte ci-dessous.', earlier: null, answeredBy: 'user', why: 'Connecting an app signs the user in to it.' }

    function send(args: Record<string, unknown> = {}) {
        return runTools.send_message({ actor: member, workspaceId: 7, args: { agentId: 'agent-own', message: 'Je reconnecte Figma', ...args }, followerId: null, listConnections: vi.fn() })
    }

    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'eng-own' } as never)
        vi.mocked(assertAgentInWorkspace).mockResolvedValue({ kind: 'coworker' } as never)
        vi.mocked(refusedAsArchived).mockResolvedValue(false)
        vi.mocked(startChat).mockResolvedValue(new Response('', { headers: { 'x-run-id': 'run-1', 'x-session-id': 'engine-s-1' } }))
        vi.mocked(ensureSessionRow).mockResolvedValue('conv-1')
        vi.mocked(getRun).mockResolvedValue(finished as never)
        vi.mocked(waitingCardIn).mockResolvedValue(null)
    })

    // RER-1170: the coworker asked for Figma on a card the caller never sees, and the answer only said "the card below".
    it('names the card a coworker stopped on that only the person completes in the app, with the link to it', async () => {
        vi.mocked(waitingCardIn).mockResolvedValue(serviceCard as never)

        const answer = await send()

        expect(waitingCardIn).toHaveBeenCalledWith('conv-1', member)
        expect(answer).toMatchObject({
            output: finished.output,
            waitingOn: { kind: 'service', toolCallId: 'call-1', answeredBy: 'user', url: 'https://app.test/?agent=agent-own&session=conv-1' },
            note: expect.stringContaining('https://app.test/?agent=agent-own&session=conv-1'),
        })
    })

    it('points a card the caller may answer to answer_card', async () => {
        vi.mocked(waitingCardIn).mockResolvedValue({ kind: 'question', toolCallId: 'call-2', ask: 'Which file?', earlier: null, answeredBy: 'answer_card' } as never)

        const { note } = (await send()) as { note: string }

        expect(note).toContain('answer_card (sessionId "conv-1", toolCallId "call-2")')
    })

    it('answers as before when nothing waits, or when the card could not be read', async () => {
        await expect(send()).resolves.not.toHaveProperty('waitingOn')

        vi.mocked(waitingCardIn).mockRejectedValue(new Error('engine down'))
        const answer = await send()
        expect(answer).not.toHaveProperty('waitingOn')
        expect(answer).toMatchObject({ output: finished.output })
    })

    it('reads no card while the run is still working', async () => {
        vi.mocked(getRun).mockResolvedValue({ ...finished, status: 'running', output: null } as never)

        await expect(send({ waitSeconds: 0 })).resolves.not.toHaveProperty('waitingOn')
        expect(waitingCardIn).not.toHaveBeenCalled()
    })

    it('names the card the Chief of Staff stopped on too, pointing to the app without a link', async () => {
        vi.mocked(sendForemanTurnAsMember).mockResolvedValue({ target: { conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'foreman' }, runId: 'run-cos', conversationId: 'conv-cos' } as never)
        vi.mocked(getRun).mockResolvedValue({ ...finished, id: 'run-cos' } as never)
        vi.mocked(waitingCardIn).mockResolvedValue(serviceCard as never)

        const answer = await send({ agentId: 'foreman' })

        expect(waitingCardIn).toHaveBeenCalledWith('conv-cos', member)
        expect(answer).toMatchObject({ waitingOn: { kind: 'service', answeredBy: 'user', url: null }, note: expect.stringContaining('Chief of Staff') })
    })

    // answer_card reads no Chief of Staff conversation, and list_pending_cards never lists one.
    it('sends a question the Chief of Staff stopped on back through send_message, never answer_card', async () => {
        vi.mocked(sendForemanTurnAsMember).mockResolvedValue({ target: { conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'foreman' }, runId: 'run-cos', conversationId: 'conv-cos' } as never)
        vi.mocked(getRun).mockResolvedValue({ ...finished, id: 'run-cos' } as never)
        vi.mocked(waitingCardIn).mockResolvedValue({ kind: 'question', toolCallId: 'call-3', ask: 'Which file?', earlier: null, answeredBy: 'answer_card' } as never)

        const { note } = (await send({ agentId: 'foreman' })) as { note: string }

        expect(note).toContain('send_message (agentId "foreman", sessionId "conv-cos")')
        expect(note).not.toContain('list_pending_cards')
    })
})

describe('list_runs', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'eng-own' } as never)
    })

    it('says who started each run, with a coworker named by its id in the app', async () => {
        vi.mocked(listRuns).mockResolvedValue([
            { id: 'run-2', status: 'done', sessionId: 's-2', stepCount: 1, starterKind: 'coworker', starterId: 'eng-alice' },
            { id: 'run-1', status: 'done', sessionId: 's-1', stepCount: 1, starterKind: 'schedule', starterId: 'daily' },
            { id: 'run-0', status: 'done', sessionId: 's-0', stepCount: 1, starterKind: null, starterId: null },
        ] as never)
        vi.mocked(coworkerRowIdsOf).mockResolvedValueOnce(new Map([['eng-alice', 'row-alice']]))

        const { runs } = (await runTools.list_runs({ actor, workspaceId: 7, args: { agentId: 'agent-own' }, followerId: null, listConnections: vi.fn() })) as { runs: { starter: unknown }[] }

        expect(runs.map(run => run.starter)).toEqual([{ kind: 'coworker', id: 'row-alice' }, { kind: 'schedule', id: 'daily' }, null])
        expect(coworkerRowIdsOf).toHaveBeenCalledWith(actor, ['eng-alice'])
    })
})
