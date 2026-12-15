import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-cache-telemetry-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

// What the provider counts on each call: the tests set how much of the cache it read.
const { provider } = vi.hoisted(() => ({ provider: { cacheRead: 0, calls: 0 } }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))
vi.mock('../tools/registry.js', () => ({ buildTools: async () => ({ tools: {}, close: async () => {} }) }))
vi.mock('../agents/providers.js', async importOriginal => {
    const { MockLanguageModelV3: Model } = await import('ai/test')
    return {
        ...(await importOriginal<object>()),
        resolveModel: () => ({
            model: new Model({
                doStream: async options => {
                    provider.calls += 1
                    const usage = {
                        inputTokens: { total: 10_000 + provider.calls, noCache: 10, cacheRead: provider.cacheRead, cacheWrite: 1_000 },
                        outputTokens: { total: 2, text: 2, reasoning: 0 },
                        raw: { cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1_000 } },
                    }
                    const parts = [
                        { type: 'stream-start', warnings: [] },
                        { type: 'text-start', id: '0' },
                        { type: 'text-delta', id: '0', delta: `answer ${provider.calls}` },
                        { type: 'text-end', id: '0' },
                        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
                    ]
                    return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }), request: { body: { model: 'mock', messages: options.prompt } } }
                },
            }),
            close: async () => {},
            quickReplies: () => [],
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
const { listRunSteps } = await import('../db/repos/telemetry.js')
const { writeMemory } = await import('../memory/store.js')
const { runAgent } = await import('./loop.js')

const id = 'cachetelemetry'

async function turn(sessionId: string, text: string) {
    const run = await runAgent(await getAgent(id), sessionId, text)
    await run.settled
    return listRunSteps(id, run.runId)
}

describe('the cache telemetry of each step', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'cache', selfImprovement: { enabled: false } }))
    })

    it('records the writes by TTL, and no break when the next turn read the cache the first one left', async () => {
        const session = await createSession(id, 'stable')
        provider.cacheRead = 0
        const [first] = await turn(session.id, 'Hello, what can you do?')
        expect(first).toMatchObject({ cacheWrite5mTokens: 0, cacheWrite1hTokens: 1_000, prefixBreak: null })
        provider.cacheRead = 9_900
        const [second] = await turn(session.id, 'Tell me more.')
        expect(second.prefixBreak).toBeNull()
    })

    // A memory written between two turns leaves every byte of the first request in the second one
    // (prompt-prefix.test.ts): a read that falls short is then the provider's doing.
    it('blames the provider, not the request, when a memory written between two turns is followed by a short read', async () => {
        const session = await createSession(id, 'memory')
        provider.cacheRead = 0
        await turn(session.id, 'Hello, what can you do?')
        await writeMemory(await getAgent(id), 'The client is a bakery chain called Pain de Mer.')
        const [second] = await turn(session.id, 'Tell me more.')
        expect(second.prefixBreak).toBe('unchanged')
    })
})
