import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-cli-partial-usage-'))

const { scenario } = vi.hoisted(() => ({ scenario: { end: 'finish' as 'finish' | 'stop' | 'error' } }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('../tools/registry.js', () => ({ buildTools: async () => ({ tools: {}, close: async () => {} }) }))
vi.mock('../connections/cli-auth.js', () => ({ ensureCliAuth: async () => () => {} }))
vi.mock('../connections/codex-auth.js', () => ({ syncCodexAuth: async () => {} }))
vi.mock('../connections/codex-plan-limits.js', () => ({ codexPlanLimits: { refresh: async () => {}, refreshStale: () => {}, pending: () => undefined, forget: () => {}, lastAttemptAt: () => 0 } }))
vi.mock('./curator.js', () => ({ curate: async () => {} }))
vi.mock('../agents/availability.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../agents/availability.js')>()),
    resolveRunModel: async () => ({ provider: 'codex', model: 'gpt-5.5', connection: { id: 'codex-cnx', provider: 'codex', env: {}, config: {} } }),
}))

// Codex runs two commands of its own and reports the usage of its turn after each model call, as the
// patched provider does, then the turn is stopped, fails, or ends: the whole turn is one step.
vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    const { liveUsagePart } = await import('./run/live-usage.js')
    const usage = (input: number, cacheRead: number, output: number) => ({ inputTokens: { total: input, noCache: input - cacheRead, cacheRead, cacheWrite: 0 }, outputTokens: { total: output, text: output, reasoning: 0 } })
    return {
        ...actual,
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async ({ abortSignal }: { abortSignal?: AbortSignal }) => ({
                    stream: new ReadableStream({
                        start(controller) {
                            void (async () => {
                                controller.enqueue({ type: 'stream-start', warnings: [] })
                                controller.enqueue(liveUsagePart(usage(100, 0, 10)))
                                controller.enqueue({ type: 'tool-call', toolCallId: 't1', toolName: 'shell_exec', input: JSON.stringify({ command: 'one' }), providerExecuted: true })
                                controller.enqueue({ type: 'tool-result', toolCallId: 't1', toolName: 'shell_exec', result: { output: 'one' } })
                                controller.enqueue(liveUsagePart(usage(300, 200, 30)))
                                controller.enqueue({ type: 'tool-call', toolCallId: 't2', toolName: 'shell_exec', input: JSON.stringify({ command: 'two' }), providerExecuted: true })
                                controller.enqueue({ type: 'tool-result', toolCallId: 't2', toolName: 'shell_exec', result: { output: 'two' } })
                                if (scenario.end === 'stop') {
                                    await new Promise(stopped => abortSignal?.addEventListener('abort', stopped, { once: true }))
                                    controller.enqueue({ type: 'error', error: abortSignal?.reason })
                                } else if (scenario.end === 'error') {
                                    controller.enqueue({ type: 'error', error: new Error('Claude Code process terminated by signal SIGKILL') })
                                } else {
                                    controller.enqueue({ type: 'text-start', id: '0' })
                                    controller.enqueue({ type: 'text-delta', id: '0', delta: 'done' })
                                    controller.enqueue({ type: 'text-end', id: '0' })
                                    controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'completed' }, usage: usage(500, 400, 50), providerMetadata: { 'codex-app-server': { threadId: 'thread-1' } } })
                                }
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
const { listRunSteps, listToolCalls } = await import('../db/repos/telemetry.js')
const { abortRun } = await import('./run-control.js')
const { runAgent } = await import('./loop.js')

const id = 'clipartialusageagent'

async function send(end: typeof scenario.end) {
    scenario.end = end
    const session = await createSession(id, end)
    return runAgent(await getAgent(id), session.id, end)
}

describe('a Claude or ChatGPT turn that ends before its finish', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'cli partial usage', selfImprovement: { enabled: false } }))
    })

    it('keeps the tokens the CLI reported when the run is stopped mid-turn', async () => {
        const run = await send('stop')
        while ((await listToolCalls(id, run.runId)).length < 2) await new Promise(r => setTimeout(r, 50))
        await abortRun(run.runId)
        await run.settled

        expect(await getRun(id, run.runId)).toMatchObject({ status: 'cancelled', stepCount: 1, inputTokens: 300, cachedInputTokens: 200, outputTokens: 30, totalTokens: 330 })
        expect(await listRunSteps(id, run.runId)).toEqual([expect.objectContaining({ stepNumber: 1, finishReason: 'cancelled', inputTokens: 300, toolCallCount: 2 })])
        expect((await listToolCalls(id, run.runId)).map(call => call.toolCallId)).toEqual(['t1', 't2'])
    }, 20_000)

    it('keeps them when the CLI fails mid-turn, in a single step', async () => {
        const run = await send('error')
        await run.settled

        expect(await getRun(id, run.runId)).toMatchObject({ status: 'error', stepCount: 1, inputTokens: 300, outputTokens: 30 })
        expect(await listRunSteps(id, run.runId)).toEqual([expect.objectContaining({ stepNumber: 1, inputTokens: 300 })])
    }, 20_000)

    it('counts the usage of the finish once when the turn ends', async () => {
        const run = await send('finish')
        await run.settled

        expect(await getRun(id, run.runId)).toMatchObject({ status: 'done', stepCount: 1, inputTokens: 500, outputTokens: 50 })
        expect(await listRunSteps(id, run.runId)).toEqual([expect.objectContaining({ stepNumber: 1, inputTokens: 500 })])
    }, 20_000)
})
