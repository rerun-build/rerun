import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-ratelimit-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { createConnection } = await import('../connections/store.js')
const { runAgent } = await import('./loop.js')

const id = 'ratelimitagent'
const AZURE_429 = JSON.stringify({ error: { code: '429', message: 'Your requests to gpt-6.1-terra for model-router-2025-11-18 in swedencentral have exceeded token rate limit.' } })
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
const delta = (choice: Record<string, unknown>) => event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: {}, finish_reason: null, ...choice }] })
const ok = [delta({ delta: { role: 'assistant', content: 'Hi!' } }), delta({ finish_reason: 'stop' }), event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [], usage: { prompt_tokens: 9, completion_tokens: 9, total_tokens: 18 } }), 'data: [DONE]\n\n']

// Each stream request takes the next answer: a 429 with these headers, or a 200.
const plan: Array<Record<string, string> | 'ok'> = []
const hits: number[] = []

describe('A custom endpoint over its rate limit', () => {
    let server: Server

    beforeAll(async () => {
        await migrate()
        server = createServer((req, res) => {
            const chunks: Buffer[] = []
            req.on('data', c => chunks.push(c)).on('end', () => {
                const body = JSON.parse(Buffer.concat(chunks).toString())
                if (!body.stream) {
                    res.writeHead(200, { 'content-type': 'application/json' })
                    res.end(JSON.stringify({ id: 'c', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'Title' }, finish_reason: 'stop' }] }))
                    return
                }
                hits.push(Date.now())
                const next = plan.shift() ?? 'ok'
                if (next === 'ok') {
                    res.writeHead(200, { 'content-type': 'text/event-stream' })
                    for (const line of ok) res.write(line)
                    res.end()
                    return
                }
                res.writeHead(429, { 'content-type': 'application/json', ...next })
                res.end(AZURE_429)
            })
        })
        await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready))
        const { port } = server.address() as { port: number }
        const connectionId = (await createConnection({ name: 'Azure', provider: 'custom', baseUrl: `http://127.0.0.1:${port}/v1`, keys: {}, models: ['m'], extraModels: ['m'] })).id
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'azure', connectionId, provider: 'custom', model: 'm', selfImprovement: { enabled: false } }))
    })

    afterAll(() => void server.close())

    // Three 429s used to be the SDK's three attempts, and the run failed before the fourth request.
    it('waits the quota out and finishes the run', async () => {
        plan.push({ 'retry-after': '1' }, { 'retry-after': '1' }, { 'retry-after': '1' }, 'ok')
        const session = await createSession(id, 'hello')
        const run = await runAgent(await getAgent(id), session.id, 'hello', undefined, undefined, undefined, { source: 'chat' })

        expect((await run.settled).kind).toBe('done')
        expect(hits).toHaveLength(4)
        expect(hits.at(-1)! - hits[0]!).toBeGreaterThanOrEqual(2_000 + 4_000 + 8_000 - 100)
    }, 40_000)
})
