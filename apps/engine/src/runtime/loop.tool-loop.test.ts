import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-loop-tool-loop-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

type PromptMessage = { role: string; content: string | Array<{ type: string; toolCallId?: string; output?: { value?: unknown } }> }

// A model that keeps sending the same call and getting the same answer (RER-817): the run stops on
// the 20th, however the calls come.
const { sent, stream } = vi.hoisted(() => ({
    sent: [] as Array<Record<string, unknown>>,
    // `cap` ends a model that would loop forever, so a run with no guard still lets the test finish.
    // `cli` runs the turn on a ChatGPT plan, whose CLI calls its tools itself.
    stream: { parts: [] as unknown[], calls: 0, cap: 200, cli: false, prompts: [] as PromptMessage[][] },
}))

vi.mock('./notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./notify.js')>()),
    sendNotification: async (input: Record<string, unknown>) => {
        sent.push(input)
        return { delivered: true }
    },
}))

vi.mock('./curator.js', () => ({ curate: async () => {} }))

vi.mock('../connections/grok-plan-limits.js', () => ({ grokPlanLimits: { refresh: async () => {}, refreshStale: () => {}, pending: () => undefined, forget: () => {}, lastAttemptAt: () => 0 } }))

vi.mock('../connections/cli-auth.js', () => ({ ensureCliAuth: async () => () => {} }))
vi.mock('../connections/codex-auth.js', () => ({ syncCodexAuth: async () => {} }))
vi.mock('../connections/codex-plan-limits.js', () => ({ codexPlanLimits: { refresh: async () => {}, refreshStale: () => {}, pending: () => undefined, forget: () => {}, lastAttemptAt: () => 0 } }))
vi.mock('../agents/availability.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/availability.js')>()
    const onChatGpt = { provider: 'codex', model: 'gpt-5.5', connection: { id: 'codex-cnx', provider: 'codex', env: {}, config: {} } }
    return { ...actual, resolveRunModel: async (...args: Parameters<typeof actual.resolveRunModel>) => (stream.cli ? onChatGpt : actual.resolveRunModel(...args)) }
})

vi.mock('../tools/registry.js', async () => {
    const { tool } = await import('ai')
    const { z } = await import('zod')
    return {
        buildTools: async () => ({
            tools: {
                probe: tool({ description: 'probe', inputSchema: z.object({ q: z.number() }), execute: async () => ({ tools: [], note: 'Give a query, or a server to list its tools.' }) }),
                broken: tool({
                    description: 'broken',
                    inputSchema: z.object({ slug: z.unknown() }),
                    execute: async (): Promise<{ saved: boolean }> => {
                        throw new Error('slug must be a string')
                    },
                }),
            },
            close: async () => {},
        }),
    }
})

vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        ...actual,
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async ({ prompt }) => {
                    stream.calls += 1
                    stream.prompts.push(prompt as PromptMessage[])
                    const parts = stream.calls >= stream.cap ? textTurn('Done.') : stream.parts
                    return {
                        stream: new ReadableStream({
                            start(controller) {
                                for (const part of parts) controller.enqueue(part as never)
                                controller.close()
                            },
                        }),
                    }
                },
            }),
            close: async () => {},
            quickReplies: () => undefined,
        }),
    }
})

const { afterEach, beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { TOOL_LOOP } = await import('@rerun/contracts')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { getRun } = await import('../db/repos/runs.js')
const { listToolCalls } = await import('../db/repos/telemetry.js')
const { TOOL_LOOP_LIMIT } = await import('./tool-loop.js')
const { runAgent } = await import('./loop.js')

const id = 'loopingagent'

const usage = { inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }

function textTurn(text: string): unknown[] {
    return [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', delta: text },
        { type: 'text-end', id: '0' },
        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
    ]
}

function callsTurn(toolName: string, input: Record<string, unknown>, count = 1): unknown[] {
    return [
        { type: 'stream-start', warnings: [] },
        ...Array.from({ length: count }, (_, i) => ({ type: 'tool-call', toolCallId: `call-${i}`, toolName, input: JSON.stringify(input) })),
        { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage },
    ]
}

const REPEATS = TOOL_LOOP_LIMIT + 5

const repeated = (each: (i: number) => unknown[]): unknown[] => Array.from({ length: REPEATS }, (_, i) => each(i)).flat()

const ranCall = (i: number, toolName: string, input: unknown) => ({ type: 'tool-call', toolCallId: `ran-${i}`, toolName, input: JSON.stringify(input), providerExecuted: true, dynamic: true })

const ranResult = (i: number, toolName: string, result: unknown, more: Record<string, unknown> = {}) => ({ type: 'tool-result', toolCallId: `ran-${i}`, toolName, result, dynamic: true, ...more })

// A turn whose tools the provider ran itself, named in none of the `tools` the SDK is given.
function ranTurn(parts: unknown[]): unknown[] {
    const [start, ...reply] = textTurn('Done.')
    return [start, ...parts, ...reply]
}

async function run(message: string, sessionId?: string) {
    sessionId ??= (await createSession(id, message)).id
    const started = await runAgent(await getAgent(id), sessionId, message, undefined, undefined, undefined, { source: 'chat' })
    await started.settled
    // The terminal event leaves after `settled` resolves.
    await new Promise(r => setTimeout(r, 10))
    return { sessionId, runId: started.runId, row: await getRun(id, started.runId) }
}

beforeAll(async () => {
    await migrate()
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'looping', selfImprovement: { enabled: false } }))
})

afterEach(() => {
    sent.length = 0
    stream.parts = []
    stream.calls = 0
    stream.cap = 200
    stream.cli = false
    stream.prompts = []
})

describe('a run that repeats the same tool call', () => {
    it('stops on the 20th identical call, one per step, and asks the model nothing more', async () => {
        stream.parts = callsTurn('probe', { q: 1 })

        const { runId, row } = await run('brief me')

        expect(row?.status).toBe('error')
        expect(row?.error).toMatch(TOOL_LOOP)
        expect(row?.error).toContain('probe')
        expect(stream.calls).toBe(TOOL_LOOP_LIMIT)
        expect((await listToolCalls(id, runId)).length).toBeLessThanOrEqual(TOOL_LOOP_LIMIT)
        expect(sent.at(-1)).toMatchObject({ event: 'agent.message.completed', kind: 'error' })
    })

    it('stops in the middle of a single step that sends the same call again and again', async () => {
        stream.parts = callsTurn('probe', { q: 1 }, TOOL_LOOP_LIMIT + 10)

        const { row } = await run('count the posts')

        expect(row?.status).toBe('error')
        expect(row?.error).toMatch(TOOL_LOOP)
        expect(stream.calls).toBe(1)
    })

    it('stops on a tool that throws the same error each time', async () => {
        stream.parts = callsTurn('broken', { slug: {} })

        const { row } = await run('save this as a skill')

        expect(row?.status).toBe('error')
        expect(row?.error).toContain('broken')
        expect(stream.calls).toBe(TOOL_LOOP_LIMIT)
    })

    it('stops on a call its schema refuses each time, which never reaches the tool', async () => {
        stream.parts = callsTurn('probe', { q: 'x' })

        const { row } = await run('look it up again')

        expect(row?.status).toBe('error')
        expect(row?.error).toMatch(TOOL_LOOP)
        expect(row?.error).toContain('probe')
        expect(stream.calls).toBe(TOOL_LOOP_LIMIT)
    })

    it('lets a run that calls the same tool a few times finish', async () => {
        stream.parts = callsTurn('probe', { q: 1 })
        stream.cap = 5

        const { row } = await run('look it up')

        expect(row?.status).toBe('done')
    })
})

// The SDK hands the result of a tool it was not given without its input (RER-2062).
describe.each([
    { where: 'a CLI', cli: true },
    { where: 'an API that runs its own search', cli: false },
])('the tools run by $where', ({ cli }) => {
    const tool = 'mcp__mailer__send_reminder'

    it('lets different calls that all get the same answer finish', async () => {
        stream.cli = cli
        stream.parts = ranTurn(repeated(i => [ranCall(i, tool, { client: i }), ranResult(i, tool, 'Sent.')]))

        const { row } = await run('remind every client')

        expect(row).toMatchObject({ status: 'done', error: null })
    })

    it('tells apart calls sent together, before any answer', async () => {
        stream.cli = cli
        stream.parts = ranTurn([...repeated(i => [ranCall(i, tool, { client: i })]), ...repeated(i => [ranResult(i, tool, 'Sent.')])])

        const { row } = await run('remind every client at once')

        expect(row).toMatchObject({ status: 'done', error: null })
    })

    it('still stops the same call that gets the same answer', async () => {
        stream.cli = cli
        stream.parts = ranTurn(repeated(i => [ranCall(i, tool, { client: 1 }), ranResult(i, tool, 'Sent.')]))

        const { row } = await run('remind the client')

        expect(row?.status).toBe('error')
        expect(row?.error).toMatch(TOOL_LOOP)
        expect(row?.error).toContain(tool)
    })
})

describe('a CLI turn', () => {
    it('stops on the same call that fails the same way each time', async () => {
        stream.cli = true
        stream.parts = ranTurn(repeated(i => [ranCall(i, 'mcp__crm__save', { id: 1 }), ranResult(i, 'mcp__crm__save', 'id is unknown', { isError: true })]))

        const { row } = await run('save the contact')

        expect(row?.status).toBe('error')
        expect(row?.error).toMatch(TOOL_LOOP)
        expect(row?.error).toContain('mcp__crm__save')
    })

    it('lets one command print the same thing again and again', async () => {
        stream.cli = true
        stream.parts = ranTurn([ranCall(0, 'exec', { command: 'npm test' }), ...repeated(() => [ranResult(0, 'exec', { type: 'output-delta', delta: '.' }, { preliminary: true })]), ranResult(0, 'exec', { exitCode: 0 })])

        const { row } = await run('run the tests')

        expect(row).toMatchObject({ status: 'done', error: null })
    })

    it.each([
        { answers: 'succeed', result: 'Saved.', more: {} },
        { answers: 'fail', result: 'id is unknown', more: { isError: true } },
    ])('leaves a conversation that goes on after the stop, with the real answer of calls that $answers', async ({ result, more }) => {
        stream.cli = true
        stream.parts = ranTurn(repeated(i => [ranCall(i, 'mcp__crm__save', { id: 1 }), ranResult(i, 'mcp__crm__save', result, more)]))
        const { sessionId } = await run('save the contact again')
        stream.parts = textTurn('Moving on.')

        const { row } = await run('go on', sessionId)

        expect(row?.status).toBe('done')
        const parts = stream.prompts.at(-1)!.flatMap(message => (typeof message.content === 'string' ? [] : message.content))
        const calls = parts.filter(part => part.type === 'tool-call')
        const results = parts.filter(part => part.type === 'tool-result')
        expect(calls.length).toBeGreaterThanOrEqual(TOOL_LOOP_LIMIT - 1)
        expect(results.map(part => part.toolCallId)).toEqual(calls.map(part => part.toolCallId))
        expect(new Set(results.map(part => part.output?.value))).toEqual(new Set([result]))
    })
})
