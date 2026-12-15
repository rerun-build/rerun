import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-summary-from-cache-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { model } = vi.hoisted(() => ({ model: { turns: [] as unknown[][], streamed: [] as unknown[], summarized: [] as unknown[], transcripts: 0 } }))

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
vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    const answer = (text: string, inputTokens: number) => ({
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: { inputTokens: { total: inputTokens, noCache: 10, cacheRead: inputTokens - 10, cacheWrite: 0 }, outputTokens: { total: 30, text: 30, reasoning: 0 } },
        warnings: [],
    })
    return {
        ...actual,
        modelFor: () =>
            new MockLanguageModelV3({
                doGenerate: async () => {
                    model.transcripts += 1
                    return answer('## Historical Task Snapshot\nFROM A TRANSCRIPT', 900) as never
                },
            }),
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async options => {
                    model.streamed.push(options.prompt)
                    const parts = model.turns.shift() ?? []
                    return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }) }
                },
                doGenerate: async options => {
                    model.summarized.push(options.prompt)
                    return answer('## Historical Task Snapshot\nFROM THE CACHE', 70_000) as never
                },
            }),
            close: async () => {},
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
const { getLatestCheckpoint } = await import('../db/repos/checkpoints.js')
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
