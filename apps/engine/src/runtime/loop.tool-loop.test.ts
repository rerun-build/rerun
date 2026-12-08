import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-loop-tool-loop-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

// A model that keeps sending the same call and getting the same answer (RER-817): the run stops on
// the 20th, however the calls come.
const { sent, stream } = vi.hoisted(() => ({
    sent: [] as Array<Record<string, unknown>>,
    // `cap` ends a model that would loop forever, so a run with no guard still lets the test finish.
    stream: { parts: [] as unknown[], calls: 0, cap: 200 },
}))

vi.mock('./notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./notify.js')>()),
    sendNotification: async (input: Record<string, unknown>) => {
        sent.push(input)
        return { delivered: true }
    },
}))

vi.mock('./curator.js', () => ({ runCurator: async () => {} }))

vi.mock('../connections/grok-plan-limits.js', () => ({ grokPlanLimits: { refresh: async () => {}, refreshStale: () => {}, pending: () => undefined, forget: () => {}, lastAttemptAt: () => 0 } }))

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
                doStream: async () => {
                    stream.calls += 1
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

async function run(message: string) {
    const session = await createSession(id, message)
    const started = await runAgent(await getAgent(id), session.id, message, undefined, undefined, undefined, { source: 'chat' })
    await started.settled
    // The terminal event leaves after `settled` resolves.
    await new Promise(r => setTimeout(r, 10))
    return { runId: started.runId, row: await getRun(id, started.runId) }
}

describe('a run that repeats the same tool call', () => {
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
    })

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
