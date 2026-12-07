import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-prompt-prefix-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { calls } = vi.hoisted(() => ({ calls: [] as Array<{ prompt: unknown }> }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))
vi.mock('../tools/registry.js', () => ({ buildTools: async () => ({ tools: {}, close: async () => {} }) }))

vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    const usage = { inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
    return {
        ...actual,
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async options => {
                    calls.push({ prompt: options.prompt })
                    const parts = [
                        { type: 'stream-start', warnings: [] },
                        { type: 'text-start', id: '0' },
                        { type: 'text-delta', id: '0', delta: `answer ${calls.length}` },
                        { type: 'text-end', id: '0' },
                        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
                    ]
                    return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }) }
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
const { writeMemory } = await import('../memory/store.js')
const { runAgent } = await import('./loop.js')

const id = 'prefixagent'

// The cache breakpoints move from one request to the next on purpose: only what the model reads counts.
function withoutCacheMarkers(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutCacheMarkers)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'providerOptions').map(([key, inner]) => [key, withoutCacheMarkers(inner)]))
}

describe('the prefix a provider caches', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'prefix', selfImprovement: { enabled: false } }))
    })

    // A memory, a table or a skill written between two turns must not change what the provider
    // already cached: every byte of the first request opens the second one, so the second pays only
    // for what is new. The state of the workspace rides in the turns (`workspace-state.ts`).
    it('opens the next turn with every byte of the previous request, even after a memory is written', async () => {
        const session = await createSession(id, 'first')
        const first = await runAgent(await getAgent(id), session.id, 'Hello, what can you do?')
        await first.settled
        await writeMemory(await getAgent(id), 'The client is a bakery chain called Pain de Mer.')
        const second = await runAgent(await getAgent(id), session.id, 'Tell me more.')
        await second.settled

        const [before, after] = calls.map(call => withoutCacheMarkers(call.prompt) as unknown[])
        expect(after.slice(0, before.length)).toEqual(before)
    })

    // A routine opens a session of its own and is its only run: its state stays in the instructions,
    // which the next run of the coworker reads back from the cache.
    it('keeps the state of the workspace in the instructions of a routine run', async () => {
        const session = await createSession(id, 'digest')
        calls.length = 0
        const run = await runAgent(await getAgent(id), session.id, 'Write the digest.', undefined, undefined, undefined, { source: 'schedule', slug: 'digest', name: 'Digest' })
        await run.settled
        const prompt = calls[0]!.prompt as Array<{ role: string; content: unknown }>
        expect(JSON.stringify(prompt.filter(message => message.role === 'system'))).toContain('<memory_index>')
        expect(JSON.stringify(prompt.filter(message => message.role === 'user'))).not.toContain('<workspace_state>')
    })
})
