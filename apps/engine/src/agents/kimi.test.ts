import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-model-'))
const { writeFakeKimi } = await import('../connections/__fixtures__/fake-kimi.js')
const fake = writeFakeKimi(mkdtempSync(resolve(tmpdir(), 'rerun-fake-kimi-acp-')))
process.env.RERUN_KIMI_PATH = fake.path

const { afterAll, afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { generateText, tool } = await import('ai')
const { z } = await import('zod')
const { mkdir, readFile, writeFile } = await import('node:fs/promises')
const { KIMI_NO_PLAN, connectionConfigSchema } = await import('@rerun/contracts')
const { kimiLanguageModel } = await import('./kimi.js')
const { stopAllAcpHosts } = await import('./acp/cli-host.js')
const { KIMI_SIGN_IN_REFUSED } = await import('./kimi-stream.js')
const { connectionDir, connectionEnvPath, kimiHomeDir } = await import('../config/paths.js')
const { readEnvFile, writeEnvFile } = await import('../lib/env-file.js')
const { kimiCredentialsPath } = await import('../connections/kimi-auth.js')
const { readCliModels } = await import('../connections/cli-models.js')
const { forgetCliThreadsOf, rememberCliThread } = await import('./cli-threads.js')
const { readFileSync } = await import('node:fs')

type Connection = NonNullable<Parameters<typeof kimiLanguageModel>[0]['connection']>
const connectionNamed = (id: string): Connection => ({ id, config: connectionConfigSchema.parse({ name: 'Kimi', provider: 'kimi', createdAt: new Date().toISOString() }), env: { KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1', KIMI_REGION: 'global' } })
const connection = connectionNamed('kimi1')

type Part = { type: string; [key: string]: unknown }

const userTurn = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text }] })

async function partsOf(model: ReturnType<typeof kimiLanguageModel>['model'], prompt: unknown[], options: { providerOptions?: Record<string, Record<string, string>>; abortSignal?: AbortSignal } = {}): Promise<Part[]> {
    const { stream } = await model.doStream({ prompt: prompt as never, ...options } as never)
    const parts: Part[] = []
    const reader = stream.getReader()
    for (;;) {
        const { done, value } = await reader.read()
        if (done) return parts
        parts.push(value as Part)
    }
}

const sent = (method: string) => fake.received().filter(message => message.method === method)

const echo = { echo: tool({ description: 'Echo the text.', inputSchema: z.object({ text: z.string() }), execute: async ({ text }) => ({ echoed: text }) }) }

const TOOL_TURN = [
    { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking it over.' } },
    { callTool: { name: 'echo', arguments: { text: 'ping' } } },
    { askPermission: { title: 'Shell' } },
    { sessionUpdate: 'usage_update', used: 52_000, size: 1_048_576 },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'It said ' } },
    { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ping.' } },
]

beforeEach(() => {
    stopAllAcpHosts()
    fake.set({ acp: { turn: TOOL_TURN } })
    fake.clearLog()
})

afterAll(() => stopAllAcpHosts())

afterEach(() => vi.restoreAllMocks())

describe('a turn on Kimi Code', () => {
    it('streams the thought, the bridged call already run, the answer, the usage and the session it ran on', async () => {
        const kimi = kimiLanguageModel({ connection, model: 'kimi/k3.1-pro', agentId: 'agent-1', system: 'You are Ana.', effort: 'max', tools: echo })
        const parts = await partsOf(kimi.model, [userTurn('Echo ping')])
        expect(parts.map(part => part.type)).toEqual([
            'stream-start',
            'response-metadata',
            'reasoning-start',
            'reasoning-delta',
            'reasoning-end',
            'tool-input-start',
            'tool-input-delta',
            'tool-input-end',
            'tool-call',
            'tool-result',
            'text-start',
            'text-delta',
            'text-delta',
            'text-end',
            'finish',
        ])
        const calls = parts.filter(part => part.type === 'tool-call')
        expect(calls[0]).toMatchObject({ toolName: 'mcp__rerun__echo', input: '{"text":"ping"}', providerExecuted: true, dynamic: true })
        const result = parts.find(part => part.type === 'tool-result')
        expect(result).toMatchObject({ toolName: 'mcp__rerun__echo' })
        expect(JSON.stringify(result!.result)).toContain('ping')
        const finish = parts.at(-1)!
        expect(finish).toMatchObject({ finishReason: { unified: 'stop', raw: 'end_turn' }, providerMetadata: { kimi: { sessionId: 'session_1' } } })
        expect(finish.usage).toMatchObject({ inputTokens: { total: 500, noCache: 100, cacheRead: 400 }, outputTokens: { total: 30, text: 20, reasoning: 10 } })
        expect(kimi.contextUsage()).toEqual({ usedTokens: 52_000, maxTokens: 240_000 })

        const newSession = sent('session/new')[0]!.params as { cwd: string; mcpServers: Array<{ name: string; headers: Array<{ value: string }> }>; _meta?: unknown }
        expect(newSession.cwd).toMatch(/connections\/kimi1\/\.kimi-code\/work$/)
        expect(newSession._meta).toBeUndefined()
        expect(newSession.mcpServers[0]).toMatchObject({ type: 'http', name: 'rerun' })
        expect(newSession.mcpServers[0]!.headers[0]!.value).toMatch(/^Bearer [0-9a-f]{64}$/)
        expect(sent('session/set_config_option').map(message => message.params)).toEqual([{ sessionId: 'session_1', configId: 'model', value: 'kimi-code/k3.1-pro' }])
        expect(fake.received().filter(message => 'permission' in message)).toEqual([
            { permission: 'mcp__rerun__echo', outcome: { outcome: { outcome: 'selected', optionId: 'approve' } } },
            { permission: 'Shell', outcome: { outcome: { outcome: 'selected', optionId: 'reject' } } },
        ])
        expect(fake.received()[0]).toMatchObject({ argv: ['acp'] })
        const prompt = (sent('session/prompt')[0]!.params as { prompt: Array<{ text: string }> }).prompt
        expect(prompt.map(block => block.text)).toEqual(['You are Ana.', 'Echo ping'])
        await kimi.close()
    })

    it('runs as Rerun\'s agent, with every MCP tool loaded at once and no search of Moonshot', async () => {
        await mkdir(kimiHomeDir('kimi-config'), { recursive: true })
        await writeFile(resolve(kimiHomeDir('kimi-config'), 'config.toml'), 'default_model = "kimi-code/kimi-for-coding"\n\n[services.moonshot_search]\nbase_url = "https://api.kimi.ai/coding/v1/search"\n\n[thinking]\nenabled = true\n')
        const kimi = kimiLanguageModel({ connection: connectionNamed('kimi-config'), model: 'kimi/kimi-for-coding', agentId: 'agent-1' })
        await partsOf(kimi.model, [userTurn('Hello')])
        const agent = await readFile(resolve(kimiHomeDir('kimi-config'), 'agents', 'agent.md'), 'utf8')
        expect(agent).toContain('name: agent\n')
        expect(agent).toContain('override: true\n')
        expect(agent).toContain('  - mcp__*\n')
        const config = await readFile(resolve(kimiHomeDir('kimi-config'), 'config.toml'), 'utf8')
        expect(config).toContain('[thinking]\nenabled = true')
        expect(config).not.toContain('moonshot_search')
        expect(config).toMatch(/\[mcp\]\ndefault_deferred = false\ntool_timeout_ms = 3600000\n$/)
    })

    it('sets the thinking level the model takes, and none on K2.7 HighSpeed', async () => {
        fake.set({ acp: { turn: [] } })
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1', effort: 'low' }).model, [userTurn('Hello')])
        expect(sent('session/set_config_option').map(message => message.params)).toEqual([{ sessionId: 'session_1', configId: 'thinking', value: 'low' }])
        fake.clearLog()
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding-highspeed', agentId: 'agent-1', effort: 'max' }).model, [userTurn('Hello')])
        expect(sent('session/set_config_option').map(message => message.params)).toEqual([{ sessionId: 'session_2', configId: 'model', value: 'kimi-code/kimi-for-coding-highspeed' }])
    })

    it('puts a session left in another mode back in the default one, where every call asks Rerun', async () => {
        fake.set({ acp: { turn: [], mode: 'yolo' } })
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])
        expect(sent('session/set_config_option').map(message => message.params)).toContainEqual({ sessionId: 'session_1', configId: 'mode', value: 'default' })
    })

    it('sends a new session the prompt and the conversation so far, a resumed one only the new message', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }] } })
        const kimi = kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1', system: 'You are Ana.' })
        const history = [userTurn('First question'), { role: 'assistant', content: [{ type: 'text', text: 'First answer' }] }, userTurn('Second question')]
        await partsOf(kimi.model, history)
        const first = (sent('session/prompt')[0]!.params as { prompt: Array<{ text: string }> }).prompt
        expect(first[0]!.text).toBe('You are Ana.')
        expect(first[1]!.text).toContain('User: First question\n\nAssistant: First answer')
        expect(first.at(-1)!.text).toBe('Second question')
        fake.clearLog()
        await partsOf(kimi.model, history, { providerOptions: { kimi: { sessionId: 'session_1' } } })
        expect(sent('session/resume')[0]!.params).toMatchObject({ sessionId: 'session_1' })
        expect((sent('session/prompt')[0]!.params as { prompt: unknown[] }).prompt).toEqual([{ type: 'text', text: 'Second question' }])
    })

    it('starts over from the transcript when the session to resume is gone', async () => {
        fake.set({ acp: { turn: [] } })
        const kimi = kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' })
        await partsOf(kimi.model, [userTurn('Hello')])
        fake.set({ acp: { goneSessions: ['session_1'], turn: [] } })
        fake.clearLog()
        const parts = await partsOf(kimi.model, [userTurn('Hello')], { providerOptions: { kimi: { sessionId: 'session_1' } } })
        expect(sent('session/resume')).toHaveLength(1)
        expect(sent('session/new')).toHaveLength(1)
        expect(parts.at(-1)).toMatchObject({ type: 'finish' })
    })

    it("starts over from the transcript when the coworker's instructions changed since the session opened", async () => {
        fake.set({ acp: { turn: [] } })
        const history = [userTurn('First question'), { role: 'assistant', content: [{ type: 'text', text: 'First answer' }] }, userTurn('Second question')]
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1', system: 'You are Ana.' }).model, history)
        fake.clearLog()
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1', system: 'You are Ana. Answer in French.' }).model, history, { providerOptions: { kimi: { sessionId: 'session_1' } } })
        expect(sent('session/resume')).toHaveLength(0)
        expect(sent('session/new')).toHaveLength(1)
        const prompt = (sent('session/prompt')[0]!.params as { prompt: Array<{ text: string }> }).prompt
        expect(prompt[0]!.text).toBe('You are Ana. Answer in French.')
        expect(prompt[1]!.text).toContain('User: First question')
    })

    it('passes a picture of the message on to the model', async () => {
        fake.set({ acp: { turn: [] } })
        const image = { role: 'user' as const, content: [{ type: 'file' as const, mediaType: 'image/png', data: 'aGVsbG8=' }, { type: 'text' as const, text: 'What is it?' }] }
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [image])
        expect((sent('session/prompt')[0]!.params as { prompt: unknown[] }).prompt).toEqual([{ type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' }, { type: 'text', text: 'What is it?' }])
    })

    it('says an account without Kimi Code has no plan, never that it is signed out', async () => {
        fake.set({ acp: { turn: [], noPlan: true } })
        const error = (await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])).find(part => part.type === 'error')
        expect((error?.error as Error).message).toBe(KIMI_NO_PLAN)
    })

    it('says a sign-in Kimi refused is to be done again', async () => {
        fake.set({ acp: { signedOut: true } })
        await expect(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow(KIMI_SIGN_IN_REFUSED)
    })

    it('says a sign-in the CLI could not renew while it set up the session is to be done again', async () => {
        fake.set({ acp: { configError: { code: -32603, message: 'Stored token for "kimi-code-env-0e4f99c69cc27850" was rejected; re-login required.' } } })
        await expect(kimiLanguageModel({ connection, model: 'kimi/k3.1-pro', agentId: 'agent-1' }).model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow(KIMI_SIGN_IN_REFUSED)
    })

    it('ends a turn at once on a retry no attempt gets past, and keeps its notice out of the answer', async () => {
        const notice = '\n\nModel request failed; retrying (attempt 2) · in 1s · provider · Error: Stored token for "kimi-code-env-0e4f99c69cc27850" was rejected; re-login required.'
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: notice } }, { waitMs: 20_000 }] } })
        const started = Date.now()
        const parts = await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])
        expect(Date.now() - started).toBeLessThan(10_000)
        expect(sent('session/cancel')).toHaveLength(1)
        expect(parts.some(part => part.type === 'text-delta')).toBe(false)
        expect(String((parts.at(-1) as { error?: unknown }).error)).toContain(KIMI_SIGN_IN_REFUSED)
    }, 15_000)

    it('lets Kimi Code retry a busy service, out of the answer', async () => {
        const notice = '\n\nModel request failed; retrying (attempt 2) · in 1s · provider · Error: 429 The engine is currently overloaded, please try again later'
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: notice } }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello' } }] } })
        const parts = await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])
        const text = parts.filter(part => part.type === 'text-delta').map(part => String(part.delta)).join('')
        expect(text).toBe('Hello')
        expect(parts.at(-1)).toMatchObject({ type: 'finish' })
    })

    it('refuses a model outside the account with the model it named', async () => {
        fake.set({ acp: { refusedModels: ['kimi-code/k3.1-pro-highspeed'] } })
        await expect(kimiLanguageModel({ connection, model: 'kimi/k3.1-pro-highspeed', agentId: 'agent-1' }).model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow('Kimi Code plan does not include `kimi/k3.1-pro-highspeed`')
    })

    it('stops a turn under way', async () => {
        fake.set({ acp: { turn: [{ waitMs: 5_000 }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'too late' } }] } })
        const stopped = new AbortController()
        setTimeout(() => stopped.abort(), 300)
        const parts = await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')], { abortSignal: stopped.signal })
        expect(sent('session/cancel')).toHaveLength(1)
        expect(parts.at(-1)).toMatchObject({ type: 'finish', finishReason: { raw: 'cancelled' } })
    }, 10_000)

    it('sends no prompt for a run stopped while its session opened, and closes the session', async () => {
        const stopped = new AbortController()
        stopped.abort()
        await expect(kimiLanguageModel({ connection, model: 'kimi/k3.1-pro', agentId: 'agent-1' }).model.doStream({ prompt: [userTurn('Hello')], abortSignal: stopped.signal } as never)).rejects.toThrow()
        expect(sent('session/prompt')).toHaveLength(0)
        expect(sent('session/close')).toHaveLength(1)
    })

    it('lets go of the process when a stopped turn never ends, and of the turn with it', async () => {
        fake.set({ acp: { ignoreCancel: true, turn: [{ waitMs: 20_000 }] } })
        const stopped = new AbortController()
        setTimeout(() => stopped.abort(), 300)
        const stuck = kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1', cancelGraceMs: 300 })
        const parts = await partsOf(stuck.model, [userTurn('Hello')], { abortSignal: stopped.signal })
        expect(parts.find(part => part.type === 'error')).toBeDefined()
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'next' } }] } })
        const next = await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-2' }).model, [userTurn('Hello')])
        expect(next.at(-1)).toMatchObject({ type: 'finish' })
    }, 10_000)

    it('runs the sub-coworkers a turn starts one after the other, while that turn waits on them', async () => {
        const child = () => partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'delegate' }).model, [userTurn('Sub-task')])
        const delegate = {
            delegate: tool({
                description: 'Run two sub-tasks at once.',
                inputSchema: z.object({}),
                execute: async () => {
                fake.set({ acp: { turn: [{ waitMs: 300 }] } })
                await Promise.all([child(), child()])
                return 'both done'
            },
        }),
    }
        fake.set({ acp: { turn: [{ callTool: { name: 'delegate', arguments: {} } }, { waitMs: 300 }] } })
        const parent = kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'foreman', tools: delegate })
        const parts = await partsOf(parent.model, [userTurn('Do both')])
        await parent.close()
        expect(parts.find(part => part.type === 'tool-result')).toMatchObject({ result: expect.stringContaining('both done') })
        // The parent's prompt stays open while its tool runs: each sub-task runs beside it, never beside the other one.
        expect(fake.received().filter(message => 'promptStarted' in message).map(turn => turn.active)).toEqual([1, 2, 2])
    }, 15_000)

    it('runs one turn at a time on a connection, whoever asks', async () => {
        fake.set({ acp: { turn: [{ waitMs: 300 }, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } }] } })
        const coworker = kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'coworker' })
        const chief = kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'foreman' })
        await Promise.all([partsOf(coworker.model, [userTurn('One')]), partsOf(chief.model, [userTurn('Two')])])
        const turns = fake.received().filter(message => 'promptStarted' in message)
        expect(turns).toHaveLength(2)
        expect(turns.map(turn => turn.active)).toEqual([1, 1])
    })

    it('keeps the refresh token the CLI turned during the run', async () => {
        await mkdir(connectionDir('kimi-sync'), { recursive: true })
        await writeEnvFile(connectionEnvPath('kimi-sync'), { KIMI_OAUTH_REFRESH_TOKEN: 'refresh-1', KIMI_REGION: 'global' })
        fake.set({ acp: { turn: [{ rotateRefreshTo: 'refresh-2' }] } })
        const held = connectionNamed('kimi-sync')
        await partsOf(kimiLanguageModel({ connection: held, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])
        await expect.poll(() => held.env.KIMI_OAUTH_REFRESH_TOKEN).toBe('refresh-2')
        expect((await readEnvFile(connectionEnvPath('kimi-sync'))).KIMI_OAUTH_REFRESH_TOKEN).toBe('refresh-2')
    })

    it('answers a one-shot call whole, its prompt first in the conversation', async () => {
        fake.set({ acp: { turn: [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'A summary.' } }] } })
        const { text } = await generateText({ model: kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, system: 'Summarise.', prompt: 'Text to summarise' })
        expect(text).toBe('A summary.')
        expect((sent('session/prompt')[0]!.params as { prompt: Array<{ text: string }> }).prompt.map(block => block.text)).toEqual(['Summarise.', 'Text to summarise'])
        await expect.poll(() => sent('session/delete').map(message => message.params)).toEqual([{ sessionId: 'session_1' }])
    })

    it('deletes, as its process starts, the old sessions no thread picks up again', async () => {
        const days = (n: number) => new Date(Date.now() - n * 24 * 60 * 60_000).toISOString()
        rememberCliThread('agent-1', 'chat-1', { threadId: 'kept-old', connectionId: connection.id, throughMessageId: 'msg-1' })
        fake.set({ acp: { turn: [], listedSessions: [{ sessionId: 'old', updatedAt: days(2) }, { sessionId: 'kept-old', updatedAt: days(3) }, { sessionId: 'recent', updatedAt: days(0) }, { sessionId: 'undated' }] } })
        await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])
        await expect.poll(() => sent('session/list')).toHaveLength(1)
        await expect.poll(() => sent('session/delete').map(message => message.params)).toEqual([{ sessionId: 'old' }])
        forgetCliThreadsOf(connection.id)
    })

    it('names the window a spent plan ran out on, and the hour it comes back read off the plan', async () => {
        const id = 'kimi-limit'
        await mkdir(resolve(kimiHomeDir(id), 'credentials'), { recursive: true })
        await writeFile(kimiCredentialsPath(kimiHomeDir(id)), JSON.stringify({ access_token: 'access-1', refresh_token: 'refresh-1', expires_at: Math.floor(Date.now() / 1000) + 600, expires_in: 900 }))
        const usages = readFileSync(new URL('../connections/__fixtures__/kimi/usages-legacy-plan.json', import.meta.url), 'utf8')
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(usages))
        fake.set({ acp: { turn: [], promptError: { code: -32603, message: "429 You've reached your 5-hour usage limit. Upgrade or wait for the reset." } } })
        const error = (await partsOf(kimiLanguageModel({ connection: connectionNamed(id), model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])).find(part => part.type === 'error')
        expect((error?.error as Error).message).toBe('Kimi Code limit reached: 5-hour window · resets Dec 18, 3:00 PM UTC')
    })

    it('names the model a tier refused, and says nothing of a reset it does not know', async () => {
        fake.set({ acp: { turn: [], promptError: { code: -32603, message: '403 Your current subscription does not have access to k3.1-pro-highspeed' } } })
        const refused = (await partsOf(kimiLanguageModel({ connection, model: 'kimi/k3.1-pro-highspeed', agentId: 'agent-1' }).model, [userTurn('Hello')])).find(part => part.type === 'error')
        expect((refused?.error as Error).message).toBe('Kimi Code plan does not include `kimi/k3.1-pro-highspeed`')
        fake.set({ acp: { turn: [], promptError: { code: -32603, message: "429 You've reached your weekly (7-day) usage limit" } } })
        const spent = (await partsOf(kimiLanguageModel({ connection, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])).find(part => part.type === 'error')
        expect((spent?.error as Error).message).toBe('Kimi Code limit reached: weekly window')
    })

    it('keeps the models a new session listed for the connection', async () => {
        fake.set({ acp: { turn: [] } })
        await partsOf(kimiLanguageModel({ connection: connectionNamed('kimi-listed'), model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model, [userTurn('Hello')])
        expect(readCliModels('kimi-listed')?.models).toEqual(['kimi/kimi-for-coding', 'kimi/kimi-for-coding-highspeed', 'kimi/k3.1-pro', 'kimi/k3.1-pro-highspeed'])
    })

    it('refuses to run without a connection', async () => {
        await expect(kimiLanguageModel({ connection: null, model: 'kimi/kimi-for-coding', agentId: 'agent-1' }).model.doStream({ prompt: [userTurn('Hello')] } as never)).rejects.toThrow('No Kimi Code plan')
    })
})
