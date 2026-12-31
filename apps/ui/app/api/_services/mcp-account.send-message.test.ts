// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { resolveRow, WORKSPACE_ID } from './mcp-account.harness'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APPROVER_ONLY, HITL_CANCELLED, MAX_TEXT_WRITE_CHARS, parseAttachments, SESSION_ARCHIVED } from '@rerun/contracts'

import { workspaceActor } from '@/app/api/_auth/access'
import { agentFilesBase, chat as engineChat, deleteFile, getRun, writeFileText } from '@/lib/engine/client'
import { sendForemanTurnAsMember } from '@/lib/foreman/member-turn'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { ensureSessionRow, resolveAgentTarget } from './chat.service'
import { dispatchAccountTool } from './mcp-account.service'

beforeEach(() => {
    vi.clearAllMocks()
    withServiceRole(fakeSupabase(resolveRow))
})

describe('send_message', () => {
    const CONN = { baseUrl: 'https://engine.test', apiKey: null }
    const member = { kind: 'user', userId: 'u-member', workspaceId: WORKSPACE_ID, role: 'member', boxScope: 'all' } as const

    beforeEach(() => {
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'engine-own' } as never)
        vi.mocked(engineChat).mockResolvedValue(new Response('down', { status: 503 }))
    })

    it('hands the engine the coworkers a member reaches, so the coworker cannot call into a Box closed to them', async () => {
        await expect(dispatchAccountTool(member, 'send_message', { agentId: 'agent-open', message: 'hi' })).rejects.toThrow(/could not be reached/)

        // No coworker of the Box closed to them, only the Chief of Staff every member reaches.
        expect(vi.mocked(engineChat).mock.calls[0][2]).toMatchObject({ callableAgentIds: ['foreman'] })
    })

    it("never opens a conversation of the Chief of Staff by its row, only through the door that keeps it the member's own", async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { agentId: 'cos-row', message: 'hi', sessionId: 'someone-else' })).rejects.toThrow(/agentId "foreman"/)
        await expect(dispatchAccountTool(member, 'send_message', { agentId: 'cos-row', message: 'hi' })).rejects.toThrow(/agentId "foreman"/)
        expect(engineChat).not.toHaveBeenCalled()
    })

    it('sends to the Chief of Staff in a conversation of the member behind the key, and refuses a key with nobody behind it', async () => {
        vi.mocked(sendForemanTurnAsMember).mockResolvedValue({ target: { conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'foreman' }, runId: 'run-cos', conversationId: 'conv-1' } as never)
        vi.mocked(getRun).mockResolvedValue({ id: 'run-cos', status: 'success', sessionId: 'engine-session', output: 'Done.' } as never)

        await expect(dispatchAccountTool(member, 'send_message', { agentId: 'foreman', message: 'hi', sessionId: 'conv-1' })).resolves.toMatchObject({ runId: 'run-cos', status: 'success', sessionId: 'conv-1', conversationId: 'conv-1', output: 'Done.' })
        expect(sendForemanTurnAsMember).toHaveBeenCalledWith(member, 'hi', 'conv-1')

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { agentId: 'foreman', message: 'hi' })).rejects.toThrow(/acts for the workspace/)
        expect(engineChat).not.toHaveBeenCalled()
    })

    it('names nobody for an API key, which reaches every Box', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { agentId: 'agent-own', message: 'hi' })).rejects.toThrow(/could not be reached/)

        expect(vi.mocked(engineChat).mock.calls[0][2]).toMatchObject({ callableAgentIds: undefined })
    })
})

describe('send_message answers', () => {
    const conn = { baseUrl: 'https://engine.test', apiKey: null }

    beforeEach(() => {
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn, engineAgentId: 'engine-own' } as never)
        vi.mocked(engineChat).mockResolvedValue(new Response(null, { status: 200, headers: { 'x-run-id': 'run-1', 'x-session-id': 'enginesession123' } }))
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'done', sessionId: 'enginesession123', output: 'Done.' } as never)
    })

    it('answers the conversation id a chat link opens, beside the engine session id', async () => {
        vi.mocked(ensureSessionRow).mockResolvedValue('4dfbb571-8f9a-4ff2-810c-11e414cb8569')

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { agentId: 'agent-own', message: 'Hello' })).resolves.toMatchObject({
            sessionId: 'enginesession123',
            conversationId: '4dfbb571-8f9a-4ff2-810c-11e414cb8569',
        })
        expect(ensureSessionRow).toHaveBeenCalledWith('agent-own', 'enginesession123', 'Hello', { source: 'api', status: 'working' })
    })

    it('answers no conversation id when the row could not be written', async () => {
        vi.mocked(ensureSessionRow).mockResolvedValue(null)

        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { agentId: 'agent-own', message: 'Hello' })).resolves.toMatchObject({ sessionId: 'enginesession123', conversationId: null })
    })
})

// RER-816: Claude's hosted connectors drop a tool call at 240 s, the Chief of Staff's hub call at 180 s.
// A run of 310 s held the answer past them, so the caller never got the run id of a message the
// Chief of Staff had carried out in full.
describe('send_message within the shortest tool call timeout of its callers', () => {
    const CALLER_TIMEOUT_MS = 180_000
    const RUN_MS = 310_000
    const member = { kind: 'user', userId: 'u-member', workspaceId: WORKSPACE_ID, role: 'admin', boxScope: 'all' } as const

    beforeEach(() => {
        vi.useFakeTimers()
        const startedAt = Date.now()
        vi.mocked(getRun).mockImplementation(async (_conn, _agent, runId) => ({ id: runId, sessionId: 'enginesession123', status: Date.now() - startedAt >= RUN_MS ? 'done' : 'running', output: null }) as never)
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'eng-own' } as never)
        vi.mocked(engineChat).mockResolvedValue(new Response(null, { status: 200, headers: { 'x-run-id': 'run-1', 'x-session-id': 'enginesession123' } }))
        vi.mocked(ensureSessionRow).mockResolvedValue(null)
        vi.mocked(sendForemanTurnAsMember).mockResolvedValue({ target: { conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'foreman' }, runId: 'run-cos', conversationId: 'conv-1' } as never)
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    async function answerWithinCallerTimeout(args: Record<string, unknown>, actor: Parameters<typeof dispatchAccountTool>[0]) {
        let answer: unknown
        const call = dispatchAccountTool(actor, 'send_message', args).then(out => {
            answer = out
        })
        await vi.advanceTimersByTimeAsync(CALLER_TIMEOUT_MS - 1)
        const answeredInTime = answer
        await vi.runAllTimersAsync()
        await call
        return answeredInTime
    }

    it('answers the Chief of Staff run id and its status before the client gives up, whatever wait was asked', async () => {
        await expect(answerWithinCallerTimeout({ agentId: 'foreman', message: 'weekly cleanup', waitSeconds: 600 }, member)).resolves.toMatchObject({ runId: 'run-cos', status: 'running', conversationId: 'conv-1', note: expect.stringContaining('get_run') })
    })

    it("answers a coworker's run id and its status before the client gives up, whatever wait was asked", async () => {
        await expect(answerWithinCallerTimeout({ agentId: 'agent-own', message: 'weekly cleanup', waitSeconds: 600 }, workspaceActor(WORKSPACE_ID))).resolves.toMatchObject({ runId: 'run-1', status: 'running', sessionId: 'enginesession123', note: expect.stringContaining('get_run') })
    })
})

// RER-1895: the engine writes a run done, then holds its conversation until the CLI is down, up to 15 s.
// A follow-up sent as soon as the answer was in failed on that hold.
describe('send_message to a conversation that is not free yet', () => {
    const CLOSING_MS = 15_000
    const followUp = { agentId: 'agent-own', message: 'And the photos?', sessionId: 'enginesession123' }

    function engineBusyFor(busyMs: number) {
        const freeAt = Date.now() + busyMs
        vi.mocked(engineChat).mockImplementation(async () =>
            Date.now() < freeAt
                ? Response.json({ error: 'a run is already in flight on this session', code: 'run_in_flight', runId: 'run-1' }, { status: 409 })
                : new Response(null, { status: 200, headers: { 'x-run-id': 'run-2', 'x-session-id': 'enginesession123' } }),
        )
    }

    async function send(args: Record<string, unknown> = {}) {
        const startedAt = Date.now()
        const sent = dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { ...followUp, ...args }).then(
            answer => ({ answer, error: null, tookMs: Date.now() - startedAt }),
            (error: Error) => ({ answer: null, error: error.message, tookMs: Date.now() - startedAt }),
        )
        await vi.runAllTimersAsync()
        return sent
    }

    beforeEach(() => {
        vi.useFakeTimers()
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { baseUrl: 'https://engine.test', apiKey: null }, engineAgentId: 'eng-own' } as never)
        vi.mocked(ensureSessionRow).mockResolvedValue(null)
        vi.mocked(getRun).mockImplementation(async (_conn, _agent, runId) => ({ id: runId, status: 'done', sessionId: 'enginesession123', output: 'Two photos.' }) as never)
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('waits for the run that just ended to let go of it, then answers the message', async () => {
        engineBusyFor(CLOSING_MS)

        await expect(send()).resolves.toMatchObject({ error: null, answer: { runId: 'run-2', status: 'done', output: 'Two photos.' } })
    })

    it('names the run to wait for when the coworker is still working in it', async () => {
        engineBusyFor(Infinity)

        const { error } = await send()

        expect(error).toContain('still working in this conversation (run run-1)')
        expect(error).toContain('get_run')
        expect(error).not.toContain('{')
    })

    it('takes that wait off waitSeconds rather than adding to it', async () => {
        engineBusyFor(CLOSING_MS)
        const freeAt = Date.now() + 600_000
        vi.mocked(getRun).mockImplementation(async (_conn, _agent, runId) => ({ id: runId, status: Date.now() < freeAt ? 'running' : 'done', sessionId: 'enginesession123', output: null }) as never)

        const { answer, tookMs } = await send({ waitSeconds: 30 })

        expect(answer).toMatchObject({ runId: 'run-2', status: 'running' })
        expect(tookMs).toBeLessThan(33_000)
    })
})

// RER-1862: a model asked to copy a long signed token into a command got it wrong, and the signature was refused.
describe('send_message with data', () => {
    const CONN = { baseUrl: 'https://engine.test', apiKey: null }
    const BASE = '/agents/engine-own/files'
    const PATH = /^chat-uploads\/[0-9a-z]{8,9}-[A-Za-z0-9_-]{6}-data\.json$/
    const DATA = { token: `eyJhbGciOiJSUzI1NiJ9.${'aZ09-_'.repeat(400)}`, motif: 'Congé d\'été "payé"', shell: '$(whoami) `id` \\ \n', jours: [1, 2.5] }
    const started = () => new Response(null, { status: 200, headers: { 'x-run-id': 'run-1', 'x-session-id': 'enginesession123' } })

    const send = (args: Record<string, unknown> = {}) => dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'send_message', { agentId: 'agent-own', message: 'Add this leave.', data: DATA, ...args })
    const written = () => vi.mocked(writeFileText).mock.calls.map(([, base, path, content]) => ({ base, path, content }))
    const deleted = () => vi.mocked(deleteFile).mock.calls.map(([, base, path]) => ({ base, path }))
    const sentMessages = () => vi.mocked(engineChat).mock.calls.map(([, , params]) => params.message)

    beforeEach(() => {
        vi.mocked(agentFilesBase).mockImplementation(id => `/agents/${id}/files`)
        vi.mocked(writeFileText).mockResolvedValue(undefined)
        vi.mocked(deleteFile).mockResolvedValue(undefined)
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: CONN, engineAgentId: 'engine-own' } as never)
        vi.mocked(engineChat).mockImplementation(async () => started())
        vi.mocked(getRun).mockResolvedValue({ id: 'run-1', status: 'done', sessionId: 'enginesession123', output: 'Done.' } as never)
        vi.mocked(ensureSessionRow).mockResolvedValue(null)
    })

    it('writes the values to a file before the message leaves, and attaches its path', async () => {
        await expect(send()).resolves.toMatchObject({ runId: 'run-1', output: 'Done.' })

        const [file] = written()
        expect(file).toMatchObject({ base: BASE, path: expect.stringMatching(PATH) })
        expect(JSON.parse(file.content)).toEqual(DATA)
        expect(parseAttachments(sentMessages()[0])).toEqual({ text: 'Add this leave.', paths: [file.path] })
        expect(vi.mocked(writeFileText).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(engineChat).mock.invocationCallOrder[0])
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it('names the conversation after the message, without the path', async () => {
        await send()

        expect(ensureSessionRow).toHaveBeenCalledWith('agent-own', 'enginesession123', 'Add this leave.', { source: 'api', status: 'working' })
    })

    it('keeps JSON sent as text to the letter, numbers past 2^53 included', async () => {
        const text = '{ "id": 12345678901234567890 }'
        await send({ data: text })

        expect(written()[0].content).toBe(text)
    })

    it('gives two calls at once a file each', async () => {
        await Promise.all([send({ message: 'First', data: { n: 1 } }), send({ message: 'Second', data: { n: 2 } })])

        const files = written()
        expect(new Set(files.map(file => file.path)).size).toBe(2)
        for (const message of sentMessages()) {
            const attached = parseAttachments(message)
            const file = files.find(({ path }) => path === attached?.paths[0])
            expect(JSON.parse(file?.content ?? 'null')).toEqual({ n: attached?.text === 'First' ? 1 : 2 })
        }
    })

    it('sends nothing when the file cannot be written, and says so', async () => {
        vi.mocked(writeFileText).mockRejectedValue(new Error('The Box has no disk space left.'))

        await expect(send()).rejects.toThrow(/could not be written.*message was not sent: The Box has no disk space left/)
        expect(engineChat).not.toHaveBeenCalled()
        expect(deleted()).toEqual([{ base: BASE, path: written()[0].path }])
    })

    it.each([
        ['an archived conversation', () => Response.json({ code: SESSION_ARCHIVED }, { status: 409 }), /archived/],
        ['an approval someone else answers', () => Response.json({ code: APPROVER_ONLY, approver: { id: 'u-9', name: 'Léa' } }, { status: 403 }), /answer_card/],
        ['a machine that refuses', () => new Response('draining', { status: 503 }), /could not be reached/],
    ])('leaves no file behind after %s', async (_case, answer, error) => {
        vi.mocked(engineChat).mockImplementation(async () => answer())

        await expect(send()).rejects.toThrow(error)
        expect(deleted()).toEqual([{ base: BASE, path: written()[0].path }])
    })

    it('attaches the same file at every retry, and removes it once the coworker stays busy', async () => {
        vi.useFakeTimers()
        try {
            vi.mocked(engineChat).mockImplementation(async () => Response.json({ code: 'run_in_flight', runId: 'run-0' }, { status: 409 }))
            const refused = expect(send()).rejects.toThrow(/still working/)
            await vi.runAllTimersAsync()
            await refused
        } finally {
            vi.useRealTimers()
        }

        expect(sentMessages().length).toBeGreaterThan(1)
        expect(new Set(sentMessages()).size).toBe(1)
        expect(deleted()).toEqual([{ base: BASE, path: written()[0].path }])
    })

    // The run may have started behind the broken connection, and it reads the file.
    it('keeps the file when the connection breaks while the message leaves', async () => {
        vi.mocked(engineChat).mockRejectedValueOnce(new Error('socket hang up'))
        await expect(send()).rejects.toThrow('socket hang up')
        for (const status of [502, 504]) {
            vi.mocked(engineChat).mockResolvedValueOnce(new Response('', { status }))
            await expect(send()).rejects.toThrow(/could not be reached/)
        }

        expect(written()).toHaveLength(3)
        expect(deleteFile).not.toHaveBeenCalled()
    })

    it('takes data up to the limit, counted once written as JSON', async () => {
        const fits = { v: 'x'.repeat(MAX_TEXT_WRITE_CHARS - '{"v":""}'.length) }
        await send({ data: fits })
        expect(written()[0].content).toHaveLength(MAX_TEXT_WRITE_CHARS)

        const over = { v: `${fits.v}x` }
        for (const data of [over, JSON.stringify(over), 'x'.repeat(MAX_TEXT_WRITE_CHARS + 1)]) await expect(send({ data })).rejects.toThrow(`over the limit of ${MAX_TEXT_WRITE_CHARS}`)
        expect(writeFileText).toHaveBeenCalledTimes(1)
        expect(engineChat).toHaveBeenCalledTimes(1)
    })

    it('refuses data with the answer to a card, and with the Chief of Staff', async () => {
        await expect(send({ message: HITL_CANCELLED.question })).rejects.toThrow(/answers a card/)
        await expect(send({ agentId: 'foreman' })).rejects.toThrow(/takes no data/)

        expect(writeFileText).not.toHaveBeenCalled()
        expect(engineChat).not.toHaveBeenCalled()
        expect(sendForemanTurnAsMember).not.toHaveBeenCalled()
    })

    it('changes nothing to a message without data', async () => {
        await send({ data: undefined })

        expect(sentMessages()).toEqual(['Add this leave.'])
        expect(writeFileText).not.toHaveBeenCalled()
    })
})
