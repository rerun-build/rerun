import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-cli-progress-'))

const { turn } = vi.hoisted(() => ({ turn: { release: () => {} } }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('../tools/registry.js', () => ({ buildTools: async () => ({ tools: {}, close: async () => {} }) }))
vi.mock('../connections/cli-auth.js', () => ({ ensureCliAuth: async () => () => {} }))
vi.mock('../connections/codex-auth.js', () => ({ syncCodexAuth: async () => {} }))
vi.mock('../connections/codex-plan-limits.js', () => ({ codexPlanLimits: { refresh: async () => {}, refreshStale: () => {}, pending: () => undefined, forget: () => {}, lastAttemptAt: () => 0 } }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))
vi.mock('../agents/availability.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../agents/availability.js')>()),
    resolveRunModel: async () => ({ provider: 'codex', model: 'gpt-5.5', connection: { id: 'codex-cnx', provider: 'codex', env: {}, config: {} } }),
}))

// Codex runs two commands of its own, one that fails, streams the output of a fourth, then holds its turn open until
// the test lets it finish: the whole turn is one step, as with the real CLI.
vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        ...actual,
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async () => ({
                    stream: new ReadableStream({
                        start(controller) {
                            void (async () => {
                                controller.enqueue({ type: 'stream-start', warnings: [] })
                                for (const n of [1, 2]) {
                                    controller.enqueue({ type: 'tool-call', toolCallId: `t${n}`, toolName: 'shell_exec', input: JSON.stringify({ command: `step ${n}` }), providerExecuted: true })
                                    controller.enqueue({ type: 'tool-result', toolCallId: `t${n}`, toolName: 'shell_exec', result: { output: `done ${n}` } })
                                }
                                controller.enqueue({ type: 'tool-call', toolCallId: 'failed', toolName: 'shell_exec', input: JSON.stringify({ command: 'exit 1' }), providerExecuted: true })
                                controller.enqueue({ type: 'tool-result', toolCallId: 'failed', toolName: 'shell_exec', result: { exitCode: 1 }, isError: true })
                                controller.enqueue({ type: 'tool-call', toolCallId: 't3', toolName: 'shell_exec', input: JSON.stringify({ command: 'step 3' }), providerExecuted: true })
                                controller.enqueue({ type: 'tool-result', toolCallId: 't3', toolName: 'shell_exec', result: { type: 'output-delta', delta: 'half' }, preliminary: true })
                                await new Promise<void>(release => (turn.release = release))
                                controller.enqueue({ type: 'tool-result', toolCallId: 't3', toolName: 'shell_exec', result: { output: 'done 3' } })
                                controller.enqueue({ type: 'text-start', id: '0' })
                                controller.enqueue({ type: 'text-delta', id: '0', delta: 'done' })
                                controller.enqueue({ type: 'text-end', id: '0' })
                                controller.enqueue({
                                    type: 'finish',
                                    finishReason: { unified: 'stop', raw: 'completed' },
                                    usage: { inputTokens: { total: 500, noCache: 50, cacheRead: 450, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } },
                                    providerMetadata: { 'codex-app-server': { threadId: 'thread-1' } },
                                })
                                controller.close()
                            })()
                        },
                    }),
                }),
            }),
            close: () => Promise.resolve(),
            quickReplies: () => undefined,
        }),
    }
})

const { beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { getRun } = await import('../db/repos/runs.js')
const { listRunSteps, listToolCalls, toolCallProgress } = await import('../db/repos/telemetry.js')
const { runAgent } = await import('./loop.js')

const id = 'cliprogressagent'

async function toolCallsOnceAtLeast(runId: string, count: number) {
    const deadline = Date.now() + 5_000
    let calls = await listToolCalls(id, runId)
    while (calls.length < count && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 50))
        calls = await listToolCalls(id, runId)
    }
    return calls
}

describe('a Claude or ChatGPT turn that runs its own tools', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'cli progress' }))
    })

    it('records each call as its result comes back, a failed one included, then never twice when the turn ends', async () => {
        const session = await createSession(id, 'long task')
        const run = await runAgent(await getAgent(id), session.id, 'long task')

        await toolCallsOnceAtLeast(run.runId, 3)
        // Long enough for the streamed output of the last call to be written, were it taken as its result.
        await new Promise(r => setTimeout(r, 300))
        const midTurn = await listToolCalls(id, run.runId)
        expect(midTurn.map(call => ({ toolCallId: call.toolCallId, stepNumber: call.stepNumber, isError: call.isError, resultJson: call.resultJson }))).toEqual([
            { toolCallId: 't1', stepNumber: 1, isError: 0, resultJson: JSON.stringify({ output: 'done 1' }) },
            { toolCallId: 't2', stepNumber: 1, isError: 0, resultJson: JSON.stringify({ output: 'done 2' }) },
            { toolCallId: 'failed', stepNumber: 1, isError: 1, resultJson: JSON.stringify({ exitCode: 1 }) },
        ])
        expect(await toolCallProgress(id, run.runId)).toEqual({ count: 3, lastAt: midTurn[2]!.createdAt })
        expect(await getRun(id, run.runId)).toMatchObject({ status: 'running', stepCount: 0 })

        turn.release()
        await run.settled

        expect((await listToolCalls(id, run.runId)).map(call => call.toolCallId)).toEqual(['t1', 't2', 'failed', 't3'])
        expect(await listRunSteps(id, run.runId)).toEqual([expect.objectContaining({ stepNumber: 1, toolCallCount: 4 })])
        expect(await getRun(id, run.runId)).toMatchObject({ status: 'done', stepCount: 1, inputTokens: 500 })
    }, 20_000)
})
