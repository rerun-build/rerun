import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-command-code-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('../connections/cli-auth.js', () => ({ ensureCliAuth: () => Promise.resolve(() => {}) }))
vi.mock('./curator.js', () => ({ curate: async () => {} }))

const { afterAll, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { generateText } = await import('ai')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { modelFor } = await import('../agents/providers.js')
const { createSession } = await import('../db/repos/sessions.js')
const { createConnection, updateConnectionKeys } = await import('../connections/store.js')
const { runAgent } = await import('./loop.js')

const HEADER = 'CommandCode-Session-Id'
const REFUSAL = { error: { message: `Missing session ID. Send a ${HEADER} header with one stable value per conversation.`, type: 'invalid_request_error', code: 'session_id_required', param: null } }
const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
const delta = (choice: Record<string, unknown>) => event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: {}, finish_reason: null, ...choice }] })
const usage = event({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [], usage: { prompt_tokens: 9, completion_tokens: 9, total_tokens: 18 } })
const ANSWER = [delta({ delta: { role: 'assistant', content: 'Hi' } }), delta({ finish_reason: 'stop' }), usage, 'data: [DONE]\n\n'].join('')

// Command Code refuses a request that names no conversation since 23/12/2026 (RER-1924).
describe('A run on Command Code', () => {
    const sent: (string | null)[] = []
    const realFetch = globalThis.fetch

    beforeAll(async () => {
        await migrate()
        globalThis.fetch = async (input, init) => {
            const { hostname, pathname } = new URL(input instanceof Request ? input.url : input)
            if (pathname.endsWith('/models')) return Response.json({ data: [{ id: 'm' }] })
            const session = new Headers(init?.headers).get(HEADER)
            sent.push(session)
            if (!session && hostname === 'api.commandcode.ai') return Response.json(REFUSAL, { status: 400 })
            if (JSON.parse(String(init?.body)).stream) return new Response(ANSWER, { headers: { 'content-type': 'text/event-stream' } })
            return Response.json({ id: 'c', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] })
        }
    })
    beforeEach(() => void sent.splice(0))
    afterAll(() => void (globalThis.fetch = realFetch))

    async function coworkerOn(id: string, baseUrl: string): Promise<string> {
        const connection = await createConnection({ name: id, provider: 'custom', baseUrl, keys: {}, models: ['m'], extraModels: ['m'] })
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: id, connectionId: connection.id, provider: 'custom', model: 'm', selfImprovement: { enabled: false } }))
        return connection.id
    }
    async function send(id: string, sessionId: string): Promise<string> {
        const run = await runAgent(await getAgent(id), sessionId, 'hello', undefined, undefined, undefined, { source: 'chat' })
        return (await run.settled).kind
    }

    it('names each conversation, with the same value from one message to the next', async () => {
        await coworkerOn('commandcode', 'https://api.commandcode.ai/provider/v1')
        const [first, second] = [await createSession('commandcode', 'a'), await createSession('commandcode', 'b')]
        expect([await send('commandcode', first.id), await send('commandcode', first.id), await send('commandcode', second.id)]).toEqual(['done', 'done', 'done'])
        expect(sent).toEqual([first.id, first.id, second.id])
    }, 30_000)

    it('names the conversation of a one-shot call such as a compaction', async () => {
        await coworkerOn('oneshot', 'https://api.commandcode.ai/provider/v1')
        const { text } = await generateText({ model: modelFor(await getAgent('oneshot'), undefined, undefined, undefined, { sessionId: 'session-7' }), prompt: 'Sum up.', maxRetries: 0 })
        expect(text).toBe('ok')
        expect(sent).toEqual(['session-7'])
    }, 30_000)

    it('replaces the value typed by hand, whatever the case of its name', async () => {
        const connectionId = await coworkerOn('typedbyhand', 'https://api.commandcode.ai/provider/v1')
        await updateConnectionKeys(connectionId, { set: { 'CUSTOM_HEADER_commandcode-session-id': 'fixed-1' }, remove: [] })
        const session = await createSession('typedbyhand', 'a')
        expect(await send('typedbyhand', session.id)).toBe('done')
        expect(sent).toEqual([session.id])
    }, 30_000)

    it.each(['https://api.groq.com/openai/v1', 'https://notcommandcode.ai/v1'])('sends nothing more to %s', async baseUrl => {
        const id = `other${new URL(baseUrl).hostname.replaceAll('.', '')}`
        await coworkerOn(id, baseUrl)
        expect(await send(id, (await createSession(id, 'a')).id)).toBe('done')
        expect(sent).toEqual([null])
    }, 30_000)
})
