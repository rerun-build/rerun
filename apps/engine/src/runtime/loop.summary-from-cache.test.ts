import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-summary-from-cache-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { model, armed } = vi.hoisted(() => ({ model: { turns: [] as unknown[][], streamed: [] as unknown[], summarized: [] as unknown[], transcripts: 0 }, armed: [] as Array<{ sessionId: string; compact: () => Promise<void> }> }))

// The summary of an idle conversation is taken when the test says so, not on a timer.
vi.mock('./idle-compaction.js', async importOriginal => ({ ...(await importOriginal<typeof import('./idle-compaction.js')>()), armIdleCompaction: (_agentId: string, sessionId: string, compact: () => Promise<void>) => armed.push({ sessionId, compact }) }))

vi.mock('./compaction/estimate.js', async importOriginal => ({ ...(await importOriginal<typeof import('./compaction/estimate.js')>()), modelCharsPerToken: () => 4 }))
vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))
// A window of 80,000 tokens, a threshold of 60,000.
vi.mock('@rerun/contracts', async importOriginal => ({ ...(await importOriginal<typeof import('@rerun/contracts')>()), modelContextWindow: () => 80_000 }))
vi.mock('../tools/registry.js', async () => {
    const { tool } = await import('ai')
    const { z } = await import('zod')
    let calls = 0
    const dump = tool({ description: 'dump', inputSchema: z.object({}), execute: async () => `DUMP-${++calls}`.padEnd(40_000, '.') })
    return { buildTools: async () => ({ tools: { dump }, close: async () => {} }) }
})
vi.mock('../agents/providers.js', async importOriginal => (await import('./__fixtures__/summary-model.js')).providersWithSummaryModel(await importOriginal<object>(), model))

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { getLatestCheckpoint } = await import('../db/repos/checkpoints.js')
const { getRun } = await import('../db/repos/runs.js')
const { listRunSteps } = await import('../db/repos/telemetry.js')
const { runAgent } = await import('./loop.js')
const { withoutCacheMarkers } = await import('./__fixtures__/cache-markers.js')

const id = 'cachesummary'
const usage = (inputTokens = 3) => ({ inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } })

const dumpTurn = (toolCallId: string) => [
    { type: 'stream-start', warnings: [] },
    { type: 'tool-call', toolCallId, toolName: 'dump', input: '{}' },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage: usage() },
]

// The provider counts the last step past the threshold: the next turn starts with a summary.
const textTurn = (text: string, inputTokens?: number) => [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: '0' },
    { type: 'text-delta', id: '0', delta: text },
    { type: 'text-end', id: '0' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: usage(inputTokens) },
]

describe('a summary taken before a turn', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'cache', selfImprovement: { enabled: false } }))
    })

    it("is asked at the end of the previous run's last request, which the provider has cached", async () => {
        model.turns = [dumpTurn('call-1'), dumpTurn('call-2'), dumpTurn('call-3'), textTurn('All dumped.', 70_000)]
        const session = await createSession(id, 'dump everything')
        expect(await (await runAgent(await getAgent(id), session.id, 'dump everything')).settled).toEqual({ kind: 'done' })
        const lastRequest = withoutCacheMarkers(model.streamed.at(-1)) as unknown[]

        model.turns = [textTurn('Done.')]
        expect(await (await runAgent(await getAgent(id), session.id, 'and now?')).settled).toEqual({ kind: 'done' })

        expect(model.summarized).toHaveLength(1)
        expect(model.transcripts).toBe(0)
        const summaryRequest = withoutCacheMarkers(model.summarized[0]) as unknown[]
        expect(summaryRequest.slice(0, lastRequest.length)).toEqual(lastRequest)
        expect(JSON.stringify(summaryRequest.slice(lastRequest.length))).toContain('All dumped.')
        expect(JSON.stringify(summaryRequest.at(-1))).toContain('Write the handoff summary now')
        expect((await getLatestCheckpoint(id, session.id))?.summaryJson).toContain('FROM THE CACHE')
        expect(JSON.stringify(model.streamed.at(-1))).toContain('FROM THE CACHE')
    })
})

// A window of 80,000 tokens: an idle conversation is summarised past 60,000, its threshold.
describe('a conversation left idle', () => {
    const id = 'idlecompaction'
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'idle', provider: 'anthropic', model: 'claude-sonnet-5-5', selfImprovement: { enabled: false } }))
    })
    beforeEach(() => {
        armed.length = 0
        model.summarized.length = 0
        model.transcripts = 0
    })

    it('is summarised from the cache, its summary filed under its last run', async () => {
        model.turns = [dumpTurn('call-1'), dumpTurn('call-2'), dumpTurn('call-3'), textTurn('All dumped.', 65_000)]
        const session = await createSession(id, 'dump everything')
        const run = await runAgent(await getAgent(id), session.id, 'dump everything')
        expect(await run.settled).toEqual({ kind: 'done' })
        expect(armed.map(entry => entry.sessionId)).toEqual([session.id])
        const costBefore = (await getRun(id, run.runId))?.costMicros ?? 0

        await armed[0]!.compact()

        expect(model.summarized).toHaveLength(1)
        expect((await getLatestCheckpoint(id, session.id))?.summaryJson).toContain('FROM THE CACHE')
        expect((await getRun(id, run.runId))?.costMicros).toBe(costBefore + 2000)
        expect((await listRunSteps(id, run.runId)).filter(step => step.finishReason === 'compaction')).toHaveLength(1)
    })

    // A small one costs little to read again, and would hold a timer and what it needs for nothing.
    it('is never armed for a conversation under 60,000 tokens', async () => {
        model.turns = [textTurn('Hello.', 2_000)]
        const session = await createSession(id, 'hello')
        expect(await (await runAgent(await getAgent(id), session.id, 'hello')).settled).toEqual({ kind: 'done' })
        expect(armed).toHaveLength(0)
    })

    // An OpenAI cache lives minutes: a summary taken an hour on would read the whole conversation at full price.
    it('is never armed for a model whose cache does not last an hour', async () => {
        model.turns = [dumpTurn('call-1'), textTurn('All dumped.', 65_000)]
        const session = await createSession(id, 'dump on openai')
        expect(await (await runAgent(await getAgent(id), session.id, 'dump everything', { provider: 'openai', model: 'gpt-6-luna' } as never)).settled).toEqual({ kind: 'done' })
        expect(armed).toHaveLength(0)
    })

    // Nobody comes back to a routine: its session ends with it.
    it('is never armed for a run nobody waits on', async () => {
        model.turns = [textTurn('Digest written.', 45_000)]
        const session = await createSession(id, 'digest')
        const run = await runAgent(await getAgent(id), session.id, 'Write the digest.', undefined, undefined, undefined, { source: 'schedule', slug: 'digest', name: 'Digest' })
        expect(await run.settled).toEqual({ kind: 'done' })
        expect(armed).toHaveLength(0)
    })
})
