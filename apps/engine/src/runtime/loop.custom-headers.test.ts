import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-custom-headers-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('../connections/cli-auth.js', () => ({ ensureCliAuth: () => Promise.resolve(() => {}) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))
vi.mock('../agents/openrouter-stream-retry.js', async importOriginal => {
    const original = await importOriginal<typeof import('../agents/openrouter-stream-retry.js')>()
    return { ...original, openrouterStreamRetryMiddleware: original.createStreamRetryMiddleware([0, 0]) }
})

const { afterAll, beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { listMessages } = await import('../db/repos/messages.js')
const { createConnection, updateConnectionKeys } = await import('../connections/store.js')
const { runAgent } = await import('./loop.js')

const id = 'gatedagent'
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
const delta = (choice: Record<string, unknown>) => event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: {}, finish_reason: null, ...choice }] })
const usage = event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [], usage: { prompt_tokens: 9, completion_tokens: 9, total_tokens: 18 } })
const says = (content: string) => [delta({ delta: { role: 'assistant', content } }), delta({ finish_reason: 'stop' }), usage, 'data: [DONE]\n\n']

// A model behind Cloudflare Access: without the service token, every request is turned away.
describe('A run on a custom endpoint behind Cloudflare Access', () => {
    let server: Server
    let connectionId: string
    const refused: string[] = []

    beforeAll(async () => {
        await migrate()
        server = createServer((req, res) => {
            const chunks: Buffer[] = []
            req.on('data', c => chunks.push(c)).on('end', () => {
                if (req.headers['cf-access-client-id'] !== 'id.access' || req.headers['cf-access-client-secret'] !== 'secret-value') {
                    refused.push(req.url ?? '')
                    res.writeHead(403, { 'content-type': 'text/plain' })
                    return res.end('Forbidden')
                }
                const body = JSON.parse(Buffer.concat(chunks).toString())
                if (!body.stream) {
                    res.writeHead(200, { 'content-type': 'application/json' })
                    return res.end(JSON.stringify({ id: 'c', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'Title' }, finish_reason: 'stop' }] }))
                }
                res.writeHead(200, { 'content-type': 'text/event-stream' })
                for (const line of says('Hi from behind the gate')) res.write(line)
                res.end()
            })
        })
        await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready))
        const { port } = server.address() as { port: number }
        connectionId = (
            await createConnection({
                name: 'Gated',
                provider: 'custom',
                baseUrl: `http://127.0.0.1:${port}/v1`,
                keys: { 'CUSTOM_HEADER_CF-Access-Client-Id': 'id.access', 'CUSTOM_HEADER_CF-Access-Client-Secret': 'secret-value' },
                models: ['m'],
                extraModels: ['m'],
            })
        ).id
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: 'gated', connectionId, provider: 'custom', model: 'm', selfImprovement: { enabled: false } }))
    })

    afterAll(() => void server.close())

    const send = async (sessionId: string, text: string) => (await runAgent(await getAgent(id), sessionId, text, undefined, undefined, undefined, { source: 'chat' })).settled

    it('sends the stored headers with the request, and the coworker answers', async () => {
        const session = await createSession(id, 'hello')
        expect((await send(session.id, 'hello')).kind).toBe('done')
        const stored = await listMessages(id, session.id)
        expect(stored.map(row => row.role)).toEqual(['user', 'assistant'])
        expect(stored.at(-1)?.contentJson).toContain('Hi from behind the gate')
    }, 30_000)

    it('fails the turn once a header is gone', async () => {
        await updateConnectionKeys(connectionId, { set: {}, remove: ['CUSTOM_HEADER_CF-Access-Client-Secret'] })
        const session = await createSession(id, 'hello')
        expect((await send(session.id, 'hello')).kind).toBe('error')
        expect(refused.length).toBeGreaterThan(0)
    }, 30_000)
})
